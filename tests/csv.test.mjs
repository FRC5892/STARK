
import assert from 'node:assert/strict';
import test from 'node:test';
import { csvTextCell, decodeCsvText } from '../apps/server/dist/csv.js';
import { leadingZeroKey, parseRosterCsv, rosterCsv } from '../apps/server/dist/student-roster-csv.js';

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

test('IDs that lost leading zeros in a spreadsheet share one comparison key',()=>{
  assert.equal(leadingZeroKey('001234'),'1234');
  assert.equal(leadingZeroKey('1234'),'1234');
  assert.equal(leadingZeroKey('0000'),'0');
  assert.equal(leadingZeroKey('0'),'0');
  assert.equal(leadingZeroKey('100200'),'100200');
  assert.notEqual(leadingZeroKey('012340'),leadingZeroKey('01234'));
});
