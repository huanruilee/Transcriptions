import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('Stage 4b Python applicator and endpoint regressions (temporary repositories only)',()=>{
 const result=spawnSync('python3',['-m','unittest','discover','-s','tests/python','-p','test_adjudication*.py'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stdout+result.stderr);
});
