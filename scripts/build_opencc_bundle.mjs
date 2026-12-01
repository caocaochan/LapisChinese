import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";

const DICT_NAMES = [
    "CJK_Compatibility_Ideographs",
    "STPhrases",
    "STPhrases_GeneratedFromRegionalPhrases",
    "STCharacters",
    "TWVariantsPhrases",
    "TWVariants",
    "TSPhrases",
    "TSCharacters",
    "TWVariantsRevPhrases",
    "TWVariantsRev",
];

function loadEsmDict(packageDir, name) {
    const file = path.join(packageDir, "dist", "esm-lib", "dict", `${name}.js`);
    const source = readFileSync(file, "utf8");
    const match = source.match(/export default\s+("[\s\S]*");?\s*$/);
    if (!match) {
        throw new Error(`Could not parse dictionary module: ${file}`);
    }
    return JSON.parse(match[1]);
}

function buildBundleSource(version, dicts) {
    const header = `/*! Derived from opencc-js ${version} (MIT License) and opencc-data ${version} (Apache-2.0 License). Modified for Lapis Chinese: trimmed to cn <-> tw (s2tw / tw2s) dictionaries with shared flat-Map lookup tables. */`;
    const body = [
        `!function(g,f){"object"==typeof exports&&"undefined"!=typeof module?f(exports):"function"==typeof define&&define.amd?define(["exports"],f):f((g="undefined"!=typeof globalThis?globalThis:g||self).OpenCC={})}(this,function(exports){"use strict";`,
        `const D=${JSON.stringify(dicts)};`,
        `function cpLen(s,i){return s.codePointAt(i)>65535?2:1}`,
        `function idsArity(c){return c>=12272&&c<=12273?2:c>=12274&&c<=12275?3:c>=12276&&c<=12287?2:0}`,
        `function idsEnd(s,i){const a=idsArity(s.codePointAt(i));if(0===a)return 0;let e=i+cpLen(s,i);for(let n=0;n<a;n+=1){if(e>=s.length)return 0;const c=idsEnd(s,e);e=c||e+cpLen(s,e)}return e}`,
        `function stepUnmatched(s,i){const e=idsEnd(s,i);return e>i?e-i:cpLen(s,i)}`,
        `class Dict{constructor(){this.map=new Map;this.maxLen=new Map}load(d){let i=0,n=d.length;const map=this.map,maxLen=this.maxLen;while(i<n){let bar=d.indexOf("|",i);if(bar===-1)bar=n;const sp=d.indexOf(" ",i);if(sp===-1||sp>bar)throw new TypeError("Invalid dictionary entry");const k=d.slice(i,sp),v=d.slice(sp+1,bar);map.set(k,v);const cp=k.codePointAt(0),prev=maxLen.get(cp)||0;if(k.length>prev)maxLen.set(cp,k.length);i=bar+1}}loadGroup(list){for(let i=list.length-1;i>=0;i-=1)this.load(list[i])}matchPrefix(s,i){const limit=this.maxLen.get(s.codePointAt(i));if(limit===undefined)return null;const maxEnd=Math.min(s.length,i+limit),map=this.map;let end=0,value;for(let j=i;j<maxEnd;){j+=cpLen(s,j);const v=map.get(s.slice(i,j));if(v!==undefined){end=j;value=v}}return end>0?{end,value}:null}}`,
        `function matchLayers(layers,s,i){let best=null;for(let k=0;k<layers.length;k+=1){const m=layers[k].matchPrefix(s,i);if(m&&(!best||m.end>best.end))best=m}return best}`,
        `function segmentWith(dict,s){const n=s.length,out=[];let orig=-1;for(let i=0;i<n;){const m=dict.matchPrefix(s,i);if(m){if(orig!==-1){out.push(s.slice(orig,i));orig=-1}out.push(s.slice(i,m.end));i=m.end}else{if(orig===-1)orig=i;i+=stepUnmatched(s,i)}}if(orig!==-1)out.push(s.slice(orig,n));return out}`,
        `function convertWith(layers,s){const n=s.length,out=[];let orig=-1;for(let i=0;i<n;){const m=layers.length===1?layers[0].matchPrefix(s,i):matchLayers(layers,s,i);if(m){if(orig!==-1){out.push(s.slice(orig,i));orig=-1}out.push(m.value);i=m.end}else{if(orig===-1)orig=i;i+=stepUnmatched(s,i)}}if(orig!==-1)out.push(s.slice(orig,n));return out.join("")}`,
        `const cache=new Map;`,
        `function getDict(key,names){let d=cache.get(key);if(!d){d=new Dict;d.loadGroup(names.map(n=>D[n]));for(const n of names)D[n]=null;cache.set(key,d)}return d}`,
        `function buildPipeline(seg,chain){const norm=getDict("norm",["CJK_Compatibility_Ideographs"]);return function(s){const normalized=convertWith([norm],s);const segments=seg?segmentWith(seg,normalized):[normalized];let cur=segments;for(let c=0;c<chain.length;c+=1){const layers=chain[c];cur=cur.map(part=>convertWith(layers,part))}return cur.join("")}}`,
        `function Converter(options){if(!options||typeof options.from!=="string"||typeof options.to!=="string")throw new Error("Please provide from and to options");if(options.from==="cn"&&options.to==="tw"){const stPhrases=getDict("stPhrases",["STPhrases","STPhrases_GeneratedFromRegionalPhrases"]);const stChars=getDict("stChars",["STCharacters"]);const twVars=getDict("twVars",["TWVariantsPhrases","TWVariants"]);return buildPipeline(stPhrases,[[stPhrases,stChars],[twVars]])}if(options.from==="tw"&&options.to==="cn"){const tsPhrases=getDict("tsPhrases",["TSPhrases"]);const tsChars=getDict("tsChars",["TSCharacters"]);const twRev=getDict("twRev",["TWVariantsRevPhrases","TWVariantsRev"]);return buildPipeline(tsPhrases,[[twRev],[tsPhrases,tsChars]])}throw new Error("Unsupported conversion: "+options.from+" -> "+options.to)}`,
        `exports.Converter=Converter;exports.default={Converter};Object.defineProperty(exports,"__esModule",{value:!0});});`,
    ].join("");
    return `${header}${body}`;
}

const packageDir = process.argv[2];
const outputDir = process.argv[3];
if (!packageDir || !outputDir) {
    console.error("Usage: node scripts/build_opencc_bundle.mjs <opencc-js-package-dir> <vendor-output-dir>");
    process.exit(1);
}

const pkg = JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8"));
const dicts = Object.fromEntries(DICT_NAMES.map(name => [name, loadEsmDict(packageDir, name)]));
const bundle = buildBundleSource(pkg.version, dicts);

mkdirSync(path.join(outputDir, "LICENSES"), {recursive: true});
const bundlePath = path.join(outputDir, "_lapis_opencc.js");
writeFileSync(bundlePath, bundle, "utf8");
copyFileSync(path.join(packageDir, "LICENSE"), path.join(outputDir, "LICENSE"));
copyFileSync(
    path.join(packageDir, "THIRD_PARTY_LICENSES.md"),
    path.join(outputDir, "THIRD_PARTY_LICENSES.md"),
);
copyFileSync(
    path.join(packageDir, "LICENSES", "Apache-2.0.txt"),
    path.join(outputDir, "LICENSES", "Apache-2.0.txt"),
);

const sha256 = createHash("sha256").update(bundle, "utf8").digest("hex");
console.log(JSON.stringify({version: pkg.version, bytes: Buffer.byteLength(bundle, "utf8"), sha256}));
