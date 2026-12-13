/**
 * Standalone offline verifier shipped inside every evidence ZIP. It has no external references and
 * its own CSP forbids network access. It reads the ZIP (stored entries) or the extracted files,
 * checks that manifest.json is canonical JCS, recomputes every SHA-256 listed in the manifest, and
 * verifies manifest.sig against pubkey.jwk with WebCrypto (Ed25519 or ECDSA P-256 / SHA-256).
 */
export const VERIFY_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>AegisJIT evidence verifier</title>
<style>
  :root { color-scheme: light dark; --bg:#FAFBFA; --ink:#11181C; --muted:#4F5B62; --rule:#D6DDDC; --accent:#1B4BD6; --allow:#067647; --deny:#B42318; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0D1114; --ink:#E6EDF3; --muted:#9BA8B4; --rule:#2A353F; --accent:#79A8FF; --allow:#6EE7B7; --deny:#FCA5A5; } }
  body { margin:0; background:var(--bg); color:var(--ink); font:14px/1.5 system-ui, sans-serif; }
  main { max-width:68ch; margin:0 auto; padding:32px 20px; }
  h1 { font-size:22px; margin:0 0 8px; letter-spacing:-0.02em; }
  p { color:var(--muted); }
  label { display:block; margin:16px 0; padding:16px; border:1px dashed var(--rule); cursor:pointer; }
  input { font-size:16px; }
  table { width:100%; border-collapse:collapse; margin-top:16px; font-size:13px; }
  td, th { text-align:left; padding:6px 4px; border-bottom:1px solid var(--rule); vertical-align:top; }
  code { font-family:ui-monospace, monospace; font-size:12px; overflow-wrap:anywhere; }
  .ok { color:var(--allow); font-weight:600; } .bad { color:var(--deny); font-weight:600; }
  #verdict { font-size:18px; font-weight:700; margin-top:16px; padding:10px 12px; border:1px solid var(--rule); border-radius:8px; }
</style>
</head>
<body>
<main>
<h1>AegisJIT evidence verifier</h1>
<p>Runs offline. Select the evidence ZIP, or select every extracted file (manifest.json, manifest.sig, pubkey.jwk, inputs/*). Nothing leaves this page.</p>
<p>Browser-generated key proves artifact integrity and consistency, not PKI identity attestation.</p>
<label>Evidence ZIP or extracted files <input id="pick" type="file" multiple></label>
<div id="verdict" role="status" aria-live="polite">Waiting for files.</div>
<table><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody id="rows"></tbody></table>
</main>
<script>
(function () {
  var te = new TextEncoder();
  var td = new TextDecoder();
  function hex(buf) { var b = new Uint8Array(buf), s = ''; for (var i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0'); return s; }
  function sha256(bytes) { return crypto.subtle.digest('SHA-256', bytes).then(hex); }
  function b64urlToBytes(s) { s = s.trim().replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function jcs(v) {
    if (v === null) return 'null';
    if (typeof v === 'number') { if (!isFinite(v)) throw new Error('non-finite number'); return JSON.stringify(v); }
    if (typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(jcs).join(',') + ']';
    var keys = Object.keys(v).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + jcs(v[k]); }).join(',') + '}';
  }
  function readZip(buf) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('Not a ZIP archive.');
    var count = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true);
    for (var n = 0; n < count; n++) {
      if (dv.getUint32(off, true) !== 0x02014b50) throw new Error('Corrupt central directory.');
      var method = dv.getUint16(off + 10, true), size = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true), extraLen = dv.getUint16(off + 30, true), commentLen = dv.getUint16(off + 32, true);
      var local = dv.getUint32(off + 42, true);
      var name = td.decode(u8.subarray(off + 46, off + 46 + nameLen));
      if (method !== 0) throw new Error('Entry ' + name + ' is compressed; this verifier expects stored entries.');
      var start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      files[name] = u8.slice(start, start + size);
      off += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }
  function row(check, ok, detail) {
    var tr = document.createElement('tr');
    var a = document.createElement('td'); a.textContent = check;
    var b = document.createElement('td'); b.textContent = ok ? 'PASS' : 'FAIL'; b.className = ok ? 'ok' : 'bad';
    var c = document.createElement('td'); var code = document.createElement('code'); code.textContent = detail; c.appendChild(code);
    tr.appendChild(a); tr.appendChild(b); tr.appendChild(c);
    document.getElementById('rows').appendChild(tr);
    return ok;
  }
  function verify(files) {
    document.getElementById('rows').textContent = '';
    var verdict = document.getElementById('verdict');
    var all = true;
    var mBytes = files['manifest.json'], sig = files['manifest.sig'], jwkBytes = files['pubkey.jwk'];
    if (!mBytes || !sig || !jwkBytes) { verdict.textContent = 'FAILED: manifest.json, manifest.sig and pubkey.jwk are required.'; verdict.className = 'bad'; return Promise.resolve(false); }
    var text = td.decode(mBytes), manifest;
    try { manifest = JSON.parse(text); } catch (e) { verdict.textContent = 'FAILED: manifest.json is not JSON.'; return Promise.resolve(false); }
    all = row('manifest.json is RFC 8785 canonical', jcs(manifest) === text, 'length ' + text.length) && all;
    var checks = (manifest.files || []).map(function (f) {
      var bytes = files[f.path] || files[f.path.split('/').pop()];
      if (!bytes) { all = row(f.path, false, 'missing from selection') && all; return Promise.resolve(); }
      return sha256(bytes).then(function (h) { all = row('SHA-256 ' + f.path, h === f.sha256, h) && all; });
    });
    return Promise.all(checks).then(function () {
      var jwk = JSON.parse(td.decode(jwkBytes));
      var ed = jwk.kty === 'OKP';
      var importAlg = ed ? { name: 'Ed25519' } : { name: 'ECDSA', namedCurve: 'P-256' };
      var verifyAlg = ed ? { name: 'Ed25519' } : { name: 'ECDSA', hash: 'SHA-256' };
      return crypto.subtle.importKey('jwk', jwk, importAlg, false, ['verify']).then(function (key) {
        return crypto.subtle.verify(verifyAlg, key, b64urlToBytes(td.decode(sig)), te.encode(text));
      }).then(function (ok) {
        all = row('Signature (' + (ed ? 'Ed25519' : 'ECDSA P-256 / SHA-256') + ')', ok, 'key thumbprint ' + ((manifest.signature || {}).key_thumbprint_sha256 || 'n/a')) && all;
        return sha256(te.encode(jcs(jwk))).then(function (t) {
          all = row('Public key thumbprint', t === (manifest.signature || {}).key_thumbprint_sha256, t) && all;
        });
      });
    }).then(function () {
      verdict.textContent = all ? 'VERIFIED: every hash and the signature check out.' : 'FAILED: see the rows marked FAIL.';
      verdict.className = all ? 'ok' : 'bad';
      document.body.setAttribute('data-verified', all ? 'true' : 'false');
      return all;
    }).catch(function (e) {
      verdict.textContent = 'FAILED: ' + e.message; verdict.className = 'bad';
      document.body.setAttribute('data-verified', 'false');
      return false;
    });
  }
  document.getElementById('pick').addEventListener('change', function (ev) {
    var list = Array.prototype.slice.call(ev.target.files || []);
    Promise.all(list.map(function (f) { return f.arrayBuffer().then(function (b) { return [f, b]; }); })).then(function (pairs) {
      var files = {};
      if (pairs.length === 1 && /\\.zip$/i.test(pairs[0][0].name)) files = readZip(pairs[0][1]);
      else pairs.forEach(function (p) { var rel = p[0].webkitRelativePath || p[0].name; var parts = rel.split('/'); var name = parts.length > 1 && parts[parts.length - 2] === 'inputs' ? 'inputs/' + parts[parts.length - 1] : parts[parts.length - 1]; files[name] = new Uint8Array(p[1]); });
      return verify(files);
    }).catch(function (e) { document.getElementById('verdict').textContent = 'FAILED: ' + e.message; document.body.setAttribute('data-verified', 'false'); });
  });
})();
</script>
</body>
</html>
`;
