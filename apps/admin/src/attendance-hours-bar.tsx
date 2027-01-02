import {Table,Text} from '@radix-ui/themes';
import {RelativeValueBar} from '../../../packages/shared/ui/relative-value-bar.js';
import {formatReportHours} from './admin-format.js';

// Only show a scale supplied by the server for the full report or meeting day.
export const validHoursMaximum=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
export function AttendanceHoursScaleHeader({max}:{max:number}){
  return <Table.ColumnHeaderCell><Text color="gray" size="1" weight="regular" wrap="nowrap">Scale: 0–{formatReportHours(max)} h</Text></Table.ColumnHeaderCell>;
}
export function AttendanceHoursBarCell({value,max}:{value:number;max:number}){
  return <Table.Cell><RelativeValueBar value={value} max={max}/></Table.Cell>;
}
