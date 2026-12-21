import {fail,webUrl} from './mvp-utils.js';
import {isIP} from 'node:net';

const dangerous=/\.(?:exe|msi|msp|dll|scr|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|reg|apk|dmg|iso|jar|sh|zip|rar|7z|tar|gz)(?:$|[/?#;&=])/i;
function checked(value){
 const link=webUrl(value);
 if(!link)return '';
 const url=new URL(link);
 let decoded;
 try{decoded=decodeURIComponent(url.pathname+url.search+url.hash);if(decoded.includes('%'))decoded=decodeURIComponent(decoded);}catch{throw fail(400,'Некорректная ссылка');}
 if(url.username||url.password||url.port||isIP(url.hostname.replace(/^\[|\]$/g,''))||!url.hostname.includes('.')||/\.(?:local|localhost|internal|test)$/i.test(url.hostname)||decoded.includes('%')||dangerous.test(decoded)||/\/releases\/download\/|\/archive\/|\/raw\//i.test(decoded)||/[\u0000-\u001f\\]/.test(decoded))throw fail(400,'Укажите HTTPS-ссылку на страницу работы, без прямого скачивания файла');
 return url;
}
export function workLink(value){
 const url=checked(value);return url?url.href:'';
}
export function repositoryLink(value){
 const url=checked(value);
 if(!url)return '';
 if(!['github.com','gitverse.ru'].includes(url.hostname)||!/^\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname)||url.search||url.hash)throw fail(400,'Укажите HTTPS-ссылку на репозиторий GitHub или GitVerse (владелец/проект)');
 return url.href;
}
