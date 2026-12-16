export const ollamaConfigured=()=>process.env.OLLAMA_ENABLED==='true'&&!!process.env.OLLAMA_MODEL;
export async function ollamaChat({messages,format,maxTokens=600,timeout=90000,fetchImpl=fetch}){
 if(!ollamaConfigured())throw Error('Ollama is not configured');
 const base=new URL(process.env.OLLAMA_BASE_URL||'http://host.docker.internal:11434');
 if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('Invalid Ollama address');
 const response=await fetchImpl(new URL('/api/chat',base),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OLLAMA_MODEL,messages,stream:false,think:false,...(format?{format}:{}),options:{temperature:0.1,num_predict:maxTokens,num_ctx:4096},keep_alive:'10m'}),signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw Error('Ollama request failed');const data=await response.json();
 const content=data.message?.content;if(typeof content!=='string'||!content.trim())throw Error('Empty model answer');return content.trim();
}
