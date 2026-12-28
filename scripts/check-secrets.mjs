// An intentionally small, high-confidence source check. Do not print matched
// values or scan developer home directories; only tracked repository files.
import {execFileSync} from 'node:child_process';
import {readFileSync,lstatSync} from 'node:fs';
const patterns=[
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{50,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
];
const paths=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const hits=[];
for(const path of paths){
  if(!lstatSync(path,{throwIfNoEntry:false})?.isFile())continue;
  if(/(?:^|\/)(?:\.env(?:\..*)?|[^/]+\.(?:pem|key|p12|pfx|sqlite3?|db))$/i.test(path)&&!path.endsWith('.example')){hits.push(path);continue;}
  const bytes=readFileSync(path);
  if(bytes.includes(0))continue;
  if(patterns.some(pattern=>pattern.test(bytes.toString('utf8'))))hits.push(path);
}
if(hits.length){
  console.error('Potential credential or private data file; inspect and remove:',hits.join('\n'));
  process.exitCode=1;
}else console.log('Tracked source credential-pattern check passed');
