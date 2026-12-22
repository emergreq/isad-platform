import {fail} from './mvp-utils.js';
import {workLink} from './submission-links.js';

export function assessmentSubmissionFormat(value='standard',kind) {
 if(!['standard','contest'].includes(value) || (value==='contest'&&!['homework','test'].includes(kind))) {
  throw fail(400,'Выберите допустимый тип сдачи');
 }
 return value;
}

export function contestParticipantId(value) {
 if(typeof value!=='string'||!value.trim()||value.trim().length>120) {
  throw fail(400,'Укажите свой номер или ID в таблице контеста');
 }
 return value.trim();
}

export function contestUrl(value,format) {
 return format==='contest'?workLink(value):'';
}
