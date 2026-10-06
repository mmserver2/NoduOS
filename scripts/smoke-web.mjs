import assert from "node:assert/strict";
import https from "node:https";
const base="https://127.0.0.1";
function get(path){return new Promise((resolve,reject)=>{const request=https.get(base+path,{rejectUnauthorized:false,timeout:5000},response=>{let body="";response.on("data",chunk=>body+=chunk);response.on("end",()=>resolve({status:response.statusCode,type:response.headers["content-type"],body}));});request.on("error",reject);request.on("timeout",()=>request.destroy(new Error("timeout")));});}
const html=await get("/");assert.equal(html.status,200);assert.match(html.type,/text\/html/);assert.match(html.body,/<div id="root">/);
const assets=[...html.body.matchAll(/(?:src|href)="(\/assets\/[^"<>]+)"/g)].map(match=>match[1]);assert.ok(assets.length>=2);
for(const asset of assets){const result=await get(asset);assert.equal(result.status,200,asset);assert.ok(!result.type.includes("text/html"),asset);assert.ok(result.body.length>100,asset);}
console.log(`PASS: HTML and ${assets.length} web assets served over HTTPS`);
