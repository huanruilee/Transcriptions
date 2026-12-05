#!/usr/bin/env python3
"""Prepare/recheck exact offline sharded review inputs. No reviewer or release verdict."""
import argparse
from pathlib import Path
import re
import runpy
import shutil
import subprocess
from types import SimpleNamespace


WORKFLOW = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('transcription-release-workflow.py'))))
LIMIT = 192000  # Offline payload only; not a promise about future prompt overhead.
OBLIGATIONS_LIMIT = 1024 * 1024
DIGEST = WORKFLOW.gate.digest
WIRE = WORKFLOW.encoded
PLAN = 'plan.json'


class Blocked(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise Blocked(message)


def fields(obj, *keys):
    require(isinstance(obj, dict) and set(obj) == set(keys), 'unknown or missing obligations fields')


def line_offsets(raw):
    """LF only; CRLF and a final unterminated line keep their original bytes."""
    boundaries = [0, *(m.end() for m in re.finditer(b'\n', raw))]
    if boundaries[-1] != len(raw):
        boundaries.append(len(raw))
    return boundaries


def line_range(obj, boundaries):
    first, last = obj['first_line'], obj['last_line']
    require(type(first) is int and type(last) is int and 1 <= first <= last < len(boundaries),
            'unknown or out-of-bounds line range')
    return first, last, boundaries[first - 1], boundaries[last]


def ref(source, path, raw, start=0, **extra) -> tuple[dict, bytes]:
    return dict(source=source, path=path, offset=start, bytes=len(raw), sha256=DIGEST(raw), **extra), raw


def patch_sections(shard, repo, manifest, diff):
    """Inventory by raw Git records, not filenames guessed from diff prose."""
    revisions = (manifest['head'], manifest['tree'], '--')
    options = ('--no-renames', '--ignore-submodules=none')
    scan = shard.git(repo, 'diff', '--raw', '-z', *options, *revisions).split(b'\0')
    require(scan[-1] == b'' and len(scan) % 2 == 1, 'invalid immutable Git change inventory')
    # Reject rewrite/copy-style patches, omissions, custom prefixes and other
    # representations we cannot unambiguously map; do not substitute new bytes.
    exact = shard.git(repo, 'diff', *shard.DIFF_ARGS[2:], *options, *revisions)
    require(exact == diff, 'packet patch differs from exact non-rename tree comparison')
    headers = {}
    for record, name in zip(scan[0:-1:2], scan[1:-1:2]):
        old, new, _, _, status = record.split()
        require((old, new, status) in ((b':000000', b'100644', b'A'), (b':000000', b'100755', b'A'))
                or (old in (b':100644', b':100755') and new in (b'100644', b'100755') and status == b'M'),
                'unsupported Git change; expected regular-file additions/modifications')
        path = name.decode('utf-8')
        WORKFLOW.safe_path(path)
        # Git default a/ and b/ headers, supporting quoted and unquoted UTF-8.
        def quote(prefix, octal):
            if not (b'"' in name or b'\x7f' in name or (octal and not name.isascii())):
                return prefix + name
            escaped = b''.join((b'\\"' if c == 34 else f'\\{c:03o}'.encode() if c == 127 or (octal and c > 127)
                                else bytes([c])) for c in name)
            return b'"' + prefix + escaped + b'"'

        for octal in (True, False):
            header = b'diff --git ' + quote(b'a/', octal) + b' ' + quote(b'b/', octal)
            require(header not in headers or headers[header] == path, 'ambiguous patch path')
            headers[header] = path
    matches = list(re.finditer(rb'^diff --git [^\n]+', diff, re.MULTILINE))
    require(matches and matches[0].start() == 0 and len(matches) == len(scan) // 2,
            'patch does not map one-to-one to effective changed paths')
    sections = {}
    for match, end in zip(matches, [m.start() for m in matches[1:]] + [len(diff)]):
        path, start = headers.get(match[0]), match.start()
        require(path is not None and path not in sections, 'unknown or duplicate patch path')
        sections[path] = (start, end, line_offsets(diff[start:end]))
    return sections


def build(packet, context, diff, manifest, inputs, obligations, obligations_sha, cap, shard):
    fields(obligations, 'version', 'files', 'dependencies', 'unresolved')
    require(type(obligations['version']) is int and obligations['version'] == 1
            and obligations['unresolved'] == [] and isinstance(obligations['files'], list)
            and isinstance(obligations['dependencies'], list), 'unsupported or unresolved review obligations')
    shards = manifest['shards']
    require(len(shards) >= 2, 'review plan requires at least two batches')
    repo = Path(packet['repo'])
    contract = WORKFLOW.load(packet['contract']['path'], True, read=lambda p: inputs[Path(p)])
    primary = {packet['source']['path']: 'session',
               **{c['binding']['path']: 'publication' for c in packet['course_sources']}}
    required_files = set(primary) | set(contract.get('allowed_derivatives', []))
    sections = patch_sections(shard, repo, manifest, diff)
    require(sections.keys() <= required_files, 'unregistered changed path')
    patch_map = []
    patch_batches = {}
    split_boundaries = set()
    shard_index = 1
    for path, (start, end, _) in sections.items():
        pieces = []
        while start < end:
            s = shards[shard_index - 1]
            stop = min(end, s['offset'] + s['bytes'])
            require(s['offset'] <= start < stop, 'invalid patch/shard intersection')
            piece, _ = ref('patch', path, diff[start:stop], start, batch=shard_index)
            pieces.append(piece)
            if stop < end:
                split_boundaries.add((path, shard_index, stop))
            if stop == s['offset'] + s['bytes']:
                shard_index += 1
            start = stop
        patch_map.append({'path': path, 'pieces': pieces})
        patch_batches[path] = {p['batch'] for p in pieces}

    shared = [ref('context', 'context.md', context)]
    if packet['source_context'] is not None:
        bound = packet['source_context']
        original = inputs[Path(bound['path'])]
        require(original.strip() and DIGEST(original) == bound['sha256'], 'missing original source context')
        shared.append(ref('source_context', Path(bound['path']).name, original))
    reads = {i: [ref('patch', s['file'], diff[s['offset']:s['offset'] + s['bytes']], s['offset'], batch=i),
                 *shared] for i, s in enumerate(shards, 1)}
    exports = []
    sources, source_batches, source_joins = {}, {}, {}
    for item in obligations['files']:
        fields(item, 'path', 'role', 'ranges')
        name, role = item['path'], item['role']
        WORKFLOW.safe_path(name)
        require(name in required_files and name not in sources, 'unknown or duplicate registered source')
        roles = (primary[name],) if name in primary else ('evidence', 'publication', 'support')
        require(role in roles and isinstance(item['ranges'], list), 'unknown source role or ranges')
        bound, raw = WORKFLOW.indexed(repo, manifest['tree'], name, shard.git)
        require(raw and b'\0' not in raw, 'registered source must be nonempty text')
        raw.decode('utf-8', errors='strict')
        boundaries = line_offsets(raw)
        cursor, assigned, exported = 1, set(), []
        for selector in item['ranges']:
            fields(selector, 'first_line', 'last_line', 'batches')
            first, last, start, end = line_range(selector, boundaries)
            batches = selector['batches']
            require(first == cursor and isinstance(batches, list) and batches
                    and all(type(b) is int and b in reads for b in batches) and batches == sorted(set(batches)),
                    'missing, overlapping or unordered source ranges/batches')
            cursor = last + 1
            exported.append(dict(selector, offset=start, bytes=end - start, sha256=DIGEST(raw[start:end])))
            assigned.update(batches)
            for batch in batches:
                reads[batch].append(ref('index', name, raw[start:end], start, git_blob=bound['git_blob'],
                                        first_line=first, last_line=last))
        require(cursor == len(boundaries) and patch_batches.get(name, set()) <= assigned,
                'registered source coverage or changed-path batch assignment incomplete')
        sources[name] = raw, boundaries, bound['git_blob'], exported
        source_batches[name] = assigned
        for left, right in zip(exported, exported[1:]):
            if set(left['batches']).isdisjoint(right['batches']):
                source_joins[name, right['offset']] = (left['batches'], right['batches'])
        exports.append(dict(bound, role=role, bytes=len(raw), ranges=exported))
    require(sources.keys() == required_files, 'missing mandatory session, publication or registered source')

    proof = list(shared)
    groups = set()
    covered, source_covered = set(), set()
    session, course = primary
    publication_link = not source_batches[session].isdisjoint(source_batches[course])
    for dependency in obligations['dependencies']:
        fields(dependency, 'id', 'spans')
        label, spans = dependency['id'], dependency['spans']
        require(isinstance(label, str) and re.fullmatch(r'[a-z0-9][a-z0-9-]{0,63}', label)
                and label not in groups and isinstance(spans, list), 'unknown or duplicate dependency')
        groups.add(label)
        previous = None
        endpoints = set()
        participants = set()
        source_starts, source_ends, primary_refs = set(), set(), {}
        for selector in spans:
            fields(selector, 'source', 'path', 'batch', 'first_line', 'last_line')
            kind, name, batch = (selector[k] for k in ('source', 'path', 'batch'))
            WORKFLOW.safe_path(name)
            require(type(batch) is int and batch in reads, 'unknown dependency batch')
            extra = {}
            if kind == 'patch' and name in sections:
                origin, section_end, boundaries = sections[name]
                first, last, start, end = line_range(selector, boundaries)
                start, end = origin + start, origin + end
                s = shards[batch - 1]
                require(s['offset'] <= start < end <= s['offset'] + s['bytes'],
                        'dependency patch span is outside its assigned shard')
                if end < section_end:
                    endpoints.add((name, batch, end, 'left'))
                if start > origin:
                    endpoints.add((name, batch - 1, start, 'right'))
                raw = diff
            elif kind == 'index' and name in sources:
                raw, boundaries, blob, exported = sources[name]
                first, last, start, end = line_range(selector, boundaries)
                require(any(batch in r['batches'] and r['first_line'] <= first <= last <= r['last_line']
                            for r in exported), 'dependency source span is not exported to its batch')
                extra['git_blob'] = blob
                source_starts.add((name, batch, start))
                source_ends.add((name, batch, end))
                if name in primary:
                    primary_refs.setdefault(name, set()).add(batch)
            else:
                raise Blocked('unknown dependency source or path')
            key = batch, kind, name
            require(previous is None or (key, start) >= previous, 'unordered or overlapping dependency spans')
            previous = key, end
            participants.add(batch)
            proof.append(ref(kind, name, raw[start:end], start, batch=batch, dependency=label,
                             first_line=first, last_line=last, **extra))
        require(len(participants) >= 2, 'dependency must reference originals from multiple batches')
        covered.update((name, batch, end) for name, batch, end, side in endpoints
                       if side == 'left' and (name, batch, end, 'right') in endpoints)
        source_covered.update((name, at) for (name, at), (left, right) in source_joins.items()
                              if any((name, b, at) in source_ends for b in left)
                              and any((name, b, at) in source_starts for b in right))
        publication_link |= any(a != b for a in primary_refs.get(session, ()) for b in primary_refs.get(course, ()))
    require(split_boundaries <= covered, 'split patch is missing paired original spans at a batch boundary')
    require(source_joins.keys() <= source_covered, 'split source is missing paired original spans at a batch boundary')
    require(publication_link, 'session and publication boundary lack a shared batch or original-span dependency')

    binding = {'packet_sha256': DIGEST(WIRE(packet) + b'\n'), 'manifest_sha256': packet['sharding']['manifest_sha256'],
               'state': packet['state'], 'mode': packet['mode'], 'context_sha256': packet['context_sha256'],
               'obligations_sha256': obligations_sha, 'max_payload_bytes': cap}
    payloads = {}

    def payload(name, ordered, **header):
        refs, body = [], bytearray()
        for region, raw in ordered:
            require(len(body) + len(raw) <= cap, 'original payload exceeds cap; no truncation')
            refs.append(dict(region, payload_offset=len(body)))
            body.extend(raw)
        data = WIRE(dict(binding, **header, reads=refs)) + b'\n' + body
        require(len(data) <= cap, 'framed payload exceeds cap; no truncation')
        payloads[name] = data
        return {'file': name, 'bytes': len(data), 'sha256': DIGEST(data)}

    batches = [payload(f'batch-{i:06d}.payload', reads[i], batch=i) for i in reads]
    cross = payload('cross-batch.payload', proof, batch_sha256s=[b['sha256'] for b in batches])
    plan = dict(binding, type='offline_sharded_review_plan', version=1, status='prepared_not_reviewed',
                changed_paths=patch_map, exports=exports, batches=batches, cross_batch=cross)
    payloads[PLAN] = WIRE(plan) + b'\n'
    return plan, payloads


def run(action, packet, obligations, obligations_sha256, plan_dir, max_payload_bytes):
    require(type(max_payload_bytes) is int and 1 <= max_payload_bytes <= LIMIT, 'invalid offline payload cap')
    packet, obligations, plan_dir = (Path(p).absolute() for p in (packet, obligations, plan_dir))
    p, context, diff, manifest, canonical, inputs, shard = WORKFLOW.validated_sharded_material(
        packet, index_attributes=True)
    root, repo = packet.parent.parent, Path(p['repo'])
    require(obligations.parent == root == plan_dir.parent, 'use private siblings of the packet attempt')
    shard.bundle_path(repo, plan_dir)
    shard.bundle_path(repo, obligations)
    raw = WORKFLOW.private_bytes(root, obligations, limit=OBLIGATIONS_LIMIT)
    require(DIGEST(raw) == obligations_sha256, 'independently supplied obligations digest mismatch')
    spec = WORKFLOW.load(obligations, read=lambda _: raw)
    plan, payloads = build(p, context, diff, manifest, inputs, spec, obligations_sha256, max_payload_bytes, shard)

    def check_files(expected):
        directory = WORKFLOW.private_dir(plan_dir)
        require({f.name for f in directory.iterdir()} == expected.keys(), 'missing or unexpected plan artifacts')
        for name, data in expected.items():
            require(WORKFLOW.private_bytes(directory, directory / name, artifact=True, limit=len(data)) == data,
                    'offline plan or original payload differs from deterministic reconstruction')

    def recheck_inputs():
        WORKFLOW.recheck_inputs(root, {**inputs, obligations: raw})
        attempt = WORKFLOW.private_dir(packet.parent)
        require(WORKFLOW.private_bytes(attempt, packet, artifact=True) == WIRE(p) + b'\n'
                and WORKFLOW.private_bytes(attempt, attempt / 'context.md', artifact=True) == context,
                'packet or context changed during review-plan preparation/check')
        shard.verify(repo, WORKFLOW.private_dir(attempt / WORKFLOW.SHARD_DIR), diff, manifest, canonical)

    if action == 'prepare':
        plan_dir.mkdir(mode=0o700)  # No overwrite; plan published last.
        try:
            for name, data in payloads.items():
                if name != PLAN:
                    shard.private_write(plan_dir / name, data)
            check_files({k: v for k, v in payloads.items() if k != PLAN})
            recheck_inputs()
            shard.private_write(plan_dir / PLAN, payloads[PLAN])
        except BaseException:
            shutil.rmtree(plan_dir)
            raise
    else:
        check_files(payloads)
        recheck_inputs()
    return plan, DIGEST(payloads[PLAN])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('prepare', 'check'))
    for flag in ('packet', 'obligations', 'obligations-sha256', 'plan-dir'):
        parser.add_argument('--' + flag, required=True)
    parser.add_argument('--max-payload-bytes', type=int, default=LIMIT)
    try:
        plan, sha = run(**vars(parser.parse_args()))
    except Blocked as exc:
        print('BLOCKED: ' + str(exc))
        return 2
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RuntimeError, subprocess.CalledProcessError) as exc:
        print('BLOCKED: offline review input validation failed (' + type(exc).__name__ + ')')
        return 2
    print(f"{plan['status']}: {len(plan['batches'])} offline batches; plan SHA256 {sha}")
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
