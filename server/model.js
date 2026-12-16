import {ollamaChat,ollamaConfigured} from './ollama.js';
export function modelProvider(){return process.env.LLM_PROVIDER||(ollamaConfigured()?'ollama':'disabled');}
export function modelConfigured(){return modelProvider()==='ollama'?ollamaConfigured():modelProvider()==='openai_compatible'&&!!process.env.LLM_API_KEY&&!!process.env.LLM_MODEL&&!!process.env.LLM_BASE_URL;}
export function modelName(){return modelProvider()==='ollama'?process.env.OLLAMA_MODEL:process.env.LLM_MODEL||null;}
export async function modelChat(options){
 const provider=modelProvider();if(provider==='ollama')return ollamaChat(options);
 if(provider!=='openai_compatible'||!modelConfigured())throw Error('Model is not configured');
 const base=new URL(process.env.LLM_BASE_URL);if(base.protocol!=='https:'||base.username||base.password)throw Error('Cloud model requires HTTPS');
 const {messages,format,maxTokens=450,timeout=60000,fetchImpl=fetch}=options;
 const response=await fetchImpl(new URL('chat/completions',base.href.endsWith('/')?base.href:base.href+'/'),{method:'POST',headers:{'Content-Type':'application/json',Authorization:(process.env.LLM_AUTH_SCHEME==='Api-Key'?'Api-Key':'Bearer')+' '+process.env.LLM_API_KEY,...(process.env.LLM_FOLDER_ID?{'x-folder-id':process.env.LLM_FOLDER_ID}:{})},body:JSON.stringify({model:process.env.LLM_MODEL,messages,stream:false,temperature:0.1,max_tokens:maxTokens,...(format?{response_format:process.env.LLM_JSON_MODE==='json_schema'&&typeof format==='object'?{type:'json_schema',json_schema:{name:'assistant_route',strict:true,schema:format}}:{type:'json_object'}}:{})}),signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw Error('Cloud model request failed');const data=await response.json();const text=data.choices?.[0]?.message?.content;
 if(typeof text!=='string'||!text.trim())throw Error('Empty model answer');return text.trim();
}
