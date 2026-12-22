import {fail} from './mvp-utils.js';
import {submissionUrl} from '../client/src/submission-url.js';

export function workLink(value){
 if(value==null||value==='')return '';
 const url=submissionUrl(value);
 if(!url)throw fail(400,'Укажите HTTPS-ссылку на страницу работы, без прямого скачивания файла');
 return url;
}

export function repositoryLink(value){
 if(value==null||value==='')return '';
 const url=submissionUrl(value,true);
 if(!url)throw fail(400,'Укажите HTTPS-ссылку на репозиторий GitHub или GitVerse (владелец/проект)');
 return url;
}
