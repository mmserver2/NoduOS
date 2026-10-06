import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
test("installer must choose and confirm the real LAN; no guessed default subnet",()=>{
 const source=readFileSync(process.env.NODEOS_WEB_SOURCE||new URL("../../apps/web/src/main.tsx",import.meta.url),"utf8");
 const wizard=source.slice(source.indexOf("function NetworkWizard("),source.indexOf("function Overview("));
 assert.ok(wizard.includes('remoteSubnet:"",routerIp:""'));
 assert.ok(wizard.includes('if(!selectedCondoId||!networkConfirmed)return'));
 assert.equal((wizard.match(/setNetworkConfirmed\(false\)/g)||[]).length,2);
 assert.ok(wizard.includes('Rede interna dos equipamentos (CIDR)'));
 assert.ok(wizard.includes('checked={networkConfirmed}'));
});
