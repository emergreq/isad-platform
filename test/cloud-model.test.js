import {test} from 'node:test';
import assert from 'node:assert/strict';
import {modelChat,modelConfigured} from '../server/model.js';
test('cloud model adapter keeps credentials on server and requires HTTPS',async()=>{
 const keys=['LLM_PROVIDER','LLM_BASE_URL','LLM_MODEL','LLM_API_KEY','LLM_JSON_MODE','LLM_AUTH_SCHEME','LLM_FOLDER_ID'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{LLM_PROVIDER:'openai_compatible',LLM_BASE_URL:'https://example.org/v1',LLM_MODEL:'test-qwen',LLM_API_KEY:'test-only-secret',LLM_JSON_MODE:'json_object',LLM_AUTH_SCHEME:'Bearer',LLM_FOLDER_ID:''});
 try{
  let captured;const text=await modelChat({messages:[{role:'user',content:'Question'}],format:{type:'object'},fetchImpl:async(url,options)=>{assert.equal(String(url),'https://example.org/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer test-only-secret');captured=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'Answer'}}]})};}});
  assert.equal(text,'Answer');assert.equal(captured.model,'test-qwen');assert.equal(captured.response_format.type,'json_object');assert.equal(captured.stream,false);
  process.env.LLM_AUTH_SCHEME='Api-Key';process.env.LLM_FOLDER_ID='test-folder';await modelChat({messages:[],fetchImpl:async(url,options)=>{assert.equal(options.headers.Authorization,'Api-Key test-only-secret');assert.equal(options.headers['x-folder-id'],'test-folder');return {ok:true,json:async()=>({choices:[{message:{content:'Yandex-compatible answer'}}]})};}});
  process.env.LLM_BASE_URL='http://example.org/v1';await assert.rejects(modelChat({messages:[]}),/HTTPS/);
  process.env.LLM_PROVIDER='disabled';assert.equal(modelConfigured(),false);await assert.rejects(modelChat({messages:[]}),/not configured/);
 }finally{for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}
});
