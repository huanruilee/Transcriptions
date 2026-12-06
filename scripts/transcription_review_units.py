#!/usr/bin/env python3
"""Bounded, verifiable evidence units over exact original bytes.

A unit is a contiguous byte range of one original artifact. Units partition the
artifact exactly: no byte is dropped, repeated or reordered. The manifest binds
the original identity (size and SHA-256), the complete ordered unit list and
each unit digest, so coverage can be verified mechanically instead of trusted.
"""
import hashlib
import json

UNIT_CAP = 16384
MANIFEST_VERSION = 1


def digest(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def split_units(raw: bytes, cap: int = UNIT_CAP) -> list:
    """Partition raw into ordered, contiguous, byte-exact units.

    Lines are kept whole where possible, but a single line longer than the cap
    is still split: a unit is never truncated and no byte is ever dropped.
    """
    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise ValueError('unit source must be non-empty bytes')
    if not isinstance(cap, int) or cap < 1:
        raise ValueError('invalid unit byte cap')
    units = []
    offset = 0
    while offset < len(raw):
        end = min(offset + cap, len(raw))
        if end < len(raw):
            boundary = raw.rfind(b'\n', offset, end)
            end = boundary + 1 if boundary >= offset else end
        chunk = bytes(raw[offset:end])
        units.append({'index': len(units) + 1, 'offset': offset, 'bytes': len(chunk),
                      'sha256': digest(chunk)})
        offset = end
    return units


def split_text_units(text: str, cap: int = UNIT_CAP) -> list:
    """Split text into bounded units at line boundaries, never truncating.

    A unit is always a whole, valid UTF-8 slice of the original text, so the
    concatenation of the units reproduces the original text byte for byte.
    """
    if not isinstance(text, str) or not text:
        raise ValueError('unit source must be non-empty text')
    if not isinstance(cap, int) or cap < 1:
        raise ValueError('invalid unit byte cap')
    chunks, current, current_bytes = [], '', 0
    for line in text.splitlines(keepends=True):
        size = len(line.encode('utf-8'))
        if size > cap:
            if current:
                chunks.append(current)
                current, current_bytes = '', 0
            piece, piece_bytes = '', 0
            for char in line:
                width = len(char.encode('utf-8'))
                if piece_bytes + width > cap:
                    chunks.append(piece)
                    piece, piece_bytes = char, width
                else:
                    piece += char
                    piece_bytes += width
            if piece:
                chunks.append(piece)
            continue
        if current_bytes + size > cap:
            chunks.append(current)
            current, current_bytes = line, size
        else:
            current += line
            current_bytes += size
    if current:
        chunks.append(current)
    units, offset = [], 0
    for index, chunk in enumerate(chunks, 1):
        raw = chunk.encode('utf-8')
        units.append({'index': index, 'offset': offset, 'bytes': len(raw),
                      'sha256': digest(raw), 'text': chunk})
        offset += len(raw)
    if offset != len(text.encode('utf-8')):
        raise ValueError('text units do not reproduce the original text')
    return units


def slice_span(raw: bytes, start: int, size: int, cap: int) -> list:
    """Partition one original byte range into ordered, line-aligned slices.

    Each slice is an exact, contiguous, complete byte range of the original:
    nothing is dropped, repeated or reordered, and no slice is a truncated
    excerpt. A range that would otherwise split a UTF-8 code point is shortened
    to the previous code-point boundary instead of producing invalid text.
    """
    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise ValueError('slice source must be non-empty bytes')
    if not all(isinstance(value, int) for value in (start, size, cap)) or \
            not 0 <= start < start + size <= len(raw) or cap < 1:
        raise ValueError('invalid slice range or byte cap')
    end, cursor, pieces = start + size, start, []
    while cursor < end:
        stop = min(cursor + cap, end)
        if stop < end:
            boundary = raw.rfind(b'\n', cursor, stop)
            if boundary >= cursor:
                stop = boundary + 1
            else:
                while stop > cursor and (raw[stop] & 0xC0) == 0x80:
                    stop -= 1
        chunk = bytes(raw[cursor:stop])
        pieces.append({'offset': cursor, 'bytes': len(chunk), 'sha256': digest(chunk)})
        cursor = stop
    if sum(piece['bytes'] for piece in pieces) != size or pieces[-1]['offset'] + pieces[-1]['bytes'] != end:
        raise ValueError('slices do not reproduce the original byte range')
    return pieces


def manifest(raw: bytes, units: list, *, artifact=None) -> dict:
    """Bind the original identity to the complete ordered unit list."""
    return {'version': MANIFEST_VERSION, 'artifact': artifact, 'artifact_bytes': len(raw),
            'artifact_sha256': digest(raw), 'unit_count': len(units), 'units': units}


def verify(raw: bytes, man: dict) -> None:
    """Mechanically verify identity, order, union and per-unit digests.

    Raises ValueError for a missing unit, an overlapping or reordered unit, a
    digest contradiction, or a manifest that does not describe these bytes.
    """
    if not isinstance(man, dict) or set(man) != {'version', 'artifact', 'artifact_bytes',
                                                 'artifact_sha256', 'unit_count', 'units'}:
        raise ValueError('unknown or missing unit manifest fields')
    if man['version'] != MANIFEST_VERSION or not isinstance(man['artifact_bytes'], int):
        raise ValueError('unsupported unit manifest version or size')
    if man['artifact_bytes'] != len(raw) or man['artifact_sha256'] != digest(raw):
        raise ValueError('unit manifest does not bind these original bytes')
    units = man['units']
    if not isinstance(units, list) or not units or man['unit_count'] != len(units):
        raise ValueError('unit manifest count does not match its unit list')
    offset = 0
    for position, unit in enumerate(units, 1):
        if not isinstance(unit, dict) or not {'index', 'offset', 'bytes', 'sha256'} <= set(unit) \
                or set(unit) - {'index', 'offset', 'bytes', 'sha256', 'text'}:
            raise ValueError('unknown or missing unit fields')
        if unit['index'] != position:
            raise ValueError('unit list is incomplete or out of order')
        if unit['offset'] != offset:
            raise ValueError('unit coverage has a gap or an overlap')
        if not isinstance(unit['bytes'], int) or unit['bytes'] < 1:
            raise ValueError('invalid unit byte count')
        end = offset + unit['bytes']
        if end > len(raw):
            raise ValueError('unit range exceeds the original artifact')
        if digest(raw[offset:end]) != unit['sha256']:
            raise ValueError('unit digest contradicts the original bytes')
        offset = end
    if offset != len(raw):
        raise ValueError('unit coverage does not reach the end of the original artifact')


def coverage(units: list) -> tuple:
    """Return the covered byte range of an ordered unit list."""
    if not units:
        return (0, 0)
    return (units[0]['offset'], units[-1]['offset'] + units[-1]['bytes'])


def allocate(units: list, budgets: list) -> list:
    """Distribute units over requests in order, within each request's byte budget.

    Returns one list of units per request. Every unit is placed exactly once;
    a unit that fits nowhere raises ValueError so the caller fails closed.
    """
    if not isinstance(budgets, list) or any(not isinstance(b, int) or b < 0 for b in budgets):
        raise ValueError('invalid per-request unit budgets')
    placed = [[] for _ in budgets]
    remaining = list(budgets)
    for unit in units:
        for index, budget in enumerate(remaining):
            if budget >= unit['bytes']:
                placed[index].append(unit)
                remaining[index] -= unit['bytes']
                break
        else:
            raise ValueError('a bounded unit does not fit any request; no truncation')
    return placed


def allocate_balanced(units: list, budgets: list) -> list:
    """Distribute units over requests, spreading the load evenly.

    Each unit goes to the request with the most remaining budget, so no single
    request carries the largest unit back alone. Every unit is placed exactly
    once; a unit that fits nowhere raises ValueError so the caller fails closed.
    """
    if not isinstance(budgets, list) or any(not isinstance(b, int) or b < 0 for b in budgets):
        raise ValueError('invalid per-request unit budgets')
    if not budgets:
        raise ValueError('invalid per-request unit budgets')
    placed = [[] for _ in budgets]
    remaining = list(budgets)
    for unit in units:
        order = sorted(range(len(budgets)), key=lambda index: (-remaining[index], index))
        for index in order:
            if remaining[index] >= unit['bytes']:
                placed[index].append(unit)
                remaining[index] -= unit['bytes']
                break
        else:
            raise ValueError('a bounded unit does not fit any request; no truncation')
    return placed


def allocate_pool(materials: list, budgets: list) -> list:
    """Distribute the units of several materials over requests in one shared quota.

    ``materials`` is a list of ``(key, units)``. Every unit is placed exactly
    once and each request's byte budget is consumed across *all* materials, so a
    second log can never reuse quota already spent by the first. A unit that
    fits nowhere raises ValueError so the caller fails closed.
    """
    if not isinstance(budgets, list) or not budgets or any(not isinstance(b, int) or b < 0 for b in budgets):
        raise ValueError('invalid per-request unit budgets')
    placed = [[] for _ in budgets]
    remaining = list(budgets)
    for key, units in materials:
        for unit in units:
            order = sorted(range(len(budgets)), key=lambda index: (-remaining[index], index))
            for index in order:
                if remaining[index] >= unit['bytes']:
                    placed[index].append((key, unit))
                    remaining[index] -= unit['bytes']
                    break
            else:
                raise ValueError('a bounded unit does not fit any request; no truncation')
    return placed


def reassemble(units: list) -> bytes:
    """Rebuild the original bytes from an ordered unit list, verifying each digest."""
    if not isinstance(units, list) or not units:
        raise ValueError('no units to reassemble')
    offset, parts = 0, []
    for position, unit in enumerate(units, 1):
        if unit['index'] != position or unit['offset'] != offset:
            raise ValueError('unit list is incomplete or out of order')
        text = unit.get('text')
        if not isinstance(text, str):
            raise ValueError('unit carries no text to verify')
        raw = text.encode('utf-8')
        if len(raw) != unit['bytes'] or digest(raw) != unit['sha256']:
            raise ValueError('unit text does not reproduce the original bytes')
        parts.append(raw)
        offset += len(raw)
    return b''.join(parts)


def encode(man: dict) -> bytes:
    return (json.dumps(man, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n').encode('ascii')
