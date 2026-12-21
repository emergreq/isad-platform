const dangerous=/\.(?:exe|msi|msp|dll|scr|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|reg|apk|dmg|iso|jar|sh|zip|rar|7z|tar|gz|deb|rpm|pkg|appx|msix|cpl|pif|sct)(?:$|[/?#;&=\s])/i;
const directHosts=new Set(['raw.githubusercontent.com','codeload.github.com','objects.githubusercontent.com','release-assets.githubusercontent.com']);

export function submissionUrl(value,repository=false){
 if(typeof value!=='string'||!value.trim())return '';
 try {
  const url=new URL(value);
  const host=url.hostname.toLowerCase().replace(/\.$/,'');
  let decoded=decodeURIComponent(url.pathname+url.search+url.hash);
  if(decoded.includes('%'))decoded=decodeURIComponent(decoded);
  if(url.protocol!=='https:'||url.username||url.password||url.port||host!==url.hostname||/^\d+(?:\.\d+){3}$/.test(host)||host.startsWith('[')||!host.includes('.')||/\.(?:local|localhost|internal|test)$/.test(host)||directHosts.has(host)||decoded.includes('%')||dangerous.test(decoded)||/\/releases\/download\/|\/archive\/|\/raw\//i.test(decoded)||/[\u0000-\u001f\\]/.test(decoded))return '';
  if(repository&&(!['github.com','gitverse.ru'].includes(host)||!/^\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/?$/.test(url.pathname)||url.search||url.hash))return '';
  return url.href;
 }catch{return '';}
}
