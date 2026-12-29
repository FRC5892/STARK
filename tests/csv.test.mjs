
import assert from 'node:assert/strict';
import test from 'node:test';
import { csvTextCell, decodeCsvText } from '../apps/server/dist/csv.js';
import { parseRosterCsv, rosterCsv } from '../apps/server/dist/student-roster-csv.js';

test('CSV text is quoted and safely reversible across supported prefix forms',()=>{
  for(const name of ['=Sample','+Sample','-Sample','@Sample','＝Sample','＋Sample','－Sample','＠Sample',' ＝Sample','\tSample','\rSample','\nSample',"'Sample","''Sample"]){
    assert.equal(csvTextCell(name),'"'+"'"+name+'"');
    assert.equal(decodeCsvText(csvTextCell(name).slice(1,-1)),name);
  }
  assert.equal(csvTextCell('Sample, "Quoted"'),'"Sample, ""Quoted"""');
  for(const name of ['=Sample','＝Sample','＋Sample','－Sample','＠Sample',"'Sample","''Sample",'Sample, "Quoted"']){
    const record={externalId:'000123',firstName:name,lastName:'Fixture',preferredName:null,graduationYear:2028,active:true};
    assert.deepEqual(parseRosterCsv(rosterCsv([record]))[0].data,record);
  }
});

