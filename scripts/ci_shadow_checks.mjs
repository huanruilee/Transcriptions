#!/usr/bin/env node
// Compatibility entry point; CI now enforces the generalized light contract.
import {spawnSync} from 'node:child_process';
const result=spawnSync(process.execPath,['scripts/ci_light_checks.mjs',...process.argv.slice(2)],{stdio:'inherit'});
process.exitCode=result.status??1;
