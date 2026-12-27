import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const owner = 'Manikanta-0611';
async function api(path) {
  const headers = {Accept: 'application/vnd.github+json'};
  if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  const response = await fetch('https://api.github.com/' + path, {
    headers, signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error('GitHub API returned ' + response.status + ' on ' + path);
  return response.json();
}

const escapeXml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const shorten = (s, max) => [...s].length > max ? [...s].slice(0,max-1).join('') + '…' : s;
function lines(message) {
  const subject = message.split(/[\r\n]/)[0].replace(/[\p{Cc}\p{Cf}]/gu, '').trim() || 'Update';
  const words = subject.split(/\s+/);
  let first = words.shift();
  while (words.length && first.length + words[0].length < 22) first += ' ' + words.shift();
  return [shorten(first,22),shorten(words.join(' '),22)];
}

function monitor(commits) {
  const n = commits.length;
  const text = (y,color,value) => `<text x="124" y="${y}" font-family="Consolas,monospace" font-size="5" font-weight="bold" fill="${color}">${escapeXml(value)}</text>`;
  const frames = commits.map(({repository,sha,commit},i) => {
    const [a,b] = lines(commit.message);
    const label = shorten(repository.name,14) + ' ' + sha.slice(0,7);
    return `<g class="log log${i}">` + text(60,'#ffb45e',label) +
      text(68,'#ffedbf',a) + text(75,'#ffedbf',b) + '</g>';
  });
  const css = n > 1 ? `
    @keyframes showCommit {0%{opacity:1}${100/n}%,100%{opacity:0}}
    .log{opacity:0;animation:showCommit ${n*6}s steps(1,end) infinite}
    ${frames.map((_,i)=>'.log'+i+'{animation-delay:'+i*6+'s}').join('')}
    @media(prefers-reduced-motion:reduce){.log{animation:none}.log0{opacity:1}}
  ` : '';
  return `<style>${css}</style><clipPath id="screen"><rect x="122" y="48" width="76" height="32"/></clipPath>
<g clip-path="url(#screen)">${text(53,'#74f5cd','$ git log --oneline')}
<g class="blink"><rect x="185" y="49" width="3" height="5" fill="#74f5cd"/></g>
${frames.join('\n')}</g>`;
}

if (process.argv.includes('--test')) {
  const mock = {repository:{name:'demo'},sha:'abcdef012',commit:{message:'A & B <script>\nprivate body'}};
  const out = monitor([mock,mock,mock]);
  assert(out.includes('A &amp; B &lt;script&gt;'));
  assert(!out.includes('private body'));
  assert(out.includes('animation-delay:12s'));
  assert(!monitor([mock]).includes('showCommit'));
  assert(lines('long '.repeat(90)).every(l=>[...l].length<=22));
  console.log('Monitor tests passed');
  process.exit(0);
}

const user = await api('users/' + owner);
const repos = new Map();
for (let page=1;;page++) {
  const batch = await api(`users/${owner}/repos?type=owner&per_page=100&page=${page}`);
  for (const repo of batch) if (!repo.private && repo.owner.id === user.id) repos.set(repo.id, repo);
  if (batch.length < 100) break;
}
assert.equal(repos.size,user.public_repos,'Incomplete repository list');
const q = encodeURIComponent(`author:${owner} is:public -repo:${owner}/${owner}`);
const results = await api('search/commits?q='+q+'&sort=committer-date&order=desc&per_page=30');
assert(!results.incomplete_results,'Incomplete commit search');
const commits = results.items.filter(c => c.repository.private === false &&
  c.repository.full_name.toLowerCase() !== (owner+'/'+owner).toLowerCase() &&
  c.author?.id === user.id).slice(0,3);
assert(commits.length,'No public commits found, preserving previous output');

const stats = [repos.size, [...repos.values()].reduce((sum,r)=>sum+r.stargazers_count,0),
  user.followers, new Date(user.created_at).getUTCFullYear()];
assert(stats.every(Number.isSafeInteger));
const read = file => readFileSync(file,'utf8').replaceAll('\r\n','\n');
let index = 0;
const strip = read('stats.svg').replace(/(font-size="11"[^>]*>)[0-9]+</g,
  (_,tag)=>tag+String(stats[index++]).padStart(2,'0')+'<');
assert.equal(index,4);
const template = read('room.svg');
const start = template.indexOf('<!-- monitor -->');
const end = template.indexOf('<!-- end monitor -->');
assert(start >= 0 && end > start);
const room = template.slice(0,start) + '<!-- monitor -->\n' + monitor(commits) + '\n' + template.slice(end);
const readme = read('README.md').replace(/alt="[^"]*public repositories[^"]*"/,
  `alt="${stats[0]} public repositories · ${stats[1]} stars received · ${stats[2]} followers · Joined in ${stats[3]}"`);
writeFileSync('room.svg',room);
writeFileSync('stats.svg',strip);
writeFileSync('README.md',readme);
console.log(stats,commits.map(c=>[c.repository.name,c.sha.slice(0,7)]));
