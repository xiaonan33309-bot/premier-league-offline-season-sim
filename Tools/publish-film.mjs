// Publish what the players of the 3D films have learned, so installed apps can download it on open
// (LeagueStore.checkPolicyUpdate, LearnedFilm in MatchFilm.swift):
//   node Tools/publish-film.mjs body FILE.json     the trained body (Film/body.js, Film/net.js)
//   node Tools/publish-film.mjs moves FILE.bin     captured moves (Tools/film-moves/build.py)
//   node Tools/publish-film.mjs body --bundled     back to what the app came with
// Writes Models/film-<name>-<version>.<ending> and its version, path and SHA-256 under "film" in
// Models/manifest.json. Commit both to main. The films check every file again before they use it, but look at
// some films with it first: serve it as learned/<name> next to Film/ (see Tools/film-check).
import fs from 'node:fs';
import crypto from 'node:crypto';
import '../Touchline/Resources/Film/net.js';
const root=new URL('../',import.meta.url),[,,name,file]=process.argv,kinds={body:['json',8e6],moves:['bin',12e6]};
if(!Object.hasOwn(kinds,name)||!file){console.error('node Tools/publish-film.mjs body|moves FILE|--bundled');process.exit(2)}
const [ending,most]=kinds[name],data=file==='--bundled'?Buffer.alloc(0):fs.readFileSync(file);
if(data.length>most)throw Error(`${data.length} bytes: the app takes ${most} at most`);
let requires=1;
if(data.length&&name==='body'){const body=JSON.parse(data);requires=body.requires;if(body.format!==1||!Number.isInteger(requires))throw Error('no trained body');Net.compile(body.net,600000)}
const url=new URL('Models/manifest.json',root),manifest=JSON.parse(fs.readFileSync(url)),version=(manifest.film?.[name]?.version??0)+1,path=`Models/film-${name}-${version}.${ending}`;
fs.writeFileSync(new URL(path,root),data);
manifest.film={format:1,...manifest.film,[name]:{version,requires,path,sha256:crypto.createHash('sha256').update(data).digest('hex')}};
fs.writeFileSync(url,JSON.stringify(manifest,null,1)+'\n');
console.log(JSON.stringify(manifest.film[name]));
