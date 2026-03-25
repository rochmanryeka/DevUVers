import React, { useState } from 'react';
import {
  Binary, Braces, Key, Hash, ArrowLeftRight, Copy, Check, Trash2,
} from 'lucide-react';

type UtilTab = 'base64' | 'jwt' | 'json' | 'string-byte' | 'url-encode' | 'hash';

export const DevUtils: React.FC = () => {
  const [activeUtil, setActiveUtil] = useState<UtilTab>('base64');

  const utils: { id: UtilTab; label: string; icon: React.ReactNode }[] = [
    { id: 'base64', label: 'Base64', icon: <Binary size={14} /> },
    { id: 'jwt', label: 'JWT Debugger', icon: <Key size={14} /> },
    { id: 'json', label: 'JSON Formatter', icon: <Braces size={14} /> },
    { id: 'string-byte', label: 'String ↔ Byte', icon: <ArrowLeftRight size={14} /> },
    { id: 'url-encode', label: 'URL Encode/Decode', icon: <Hash size={14} /> },
    { id: 'hash', label: 'Hash Generator', icon: <Hash size={14} /> },
  ];

  return (
    <div className="devutils-layout">
      <div className="devutils-sidebar">
        <div className="devutils-sidebar-title">Dev Utilities</div>
        {utils.map((u) => (
          <button
            key={u.id}
            className={`devutils-nav-item ${activeUtil === u.id ? 'active' : ''}`}
            onClick={() => setActiveUtil(u.id)}
          >
            {u.icon}
            <span>{u.label}</span>
          </button>
        ))}
      </div>
      <div className="devutils-content">
        {activeUtil === 'base64' && <Base64Tool />}
        {activeUtil === 'jwt' && <JwtTool />}
        {activeUtil === 'json' && <JsonTool />}
        {activeUtil === 'string-byte' && <StringByteTool />}
        {activeUtil === 'url-encode' && <UrlEncodeTool />}
        {activeUtil === 'hash' && <HashTool />}
      </div>
    </div>
  );
};

/* ─── Clipboard button helper ─── */
const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-sm btn-secondary"
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
};

/* ─── Base64 Encode/Decode ─── */
const Base64Tool: React.FC = () => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');

  const convert = () => {
    try {
      if (mode === 'encode') {
        setOutput(btoa(unescape(encodeURIComponent(input))));
      } else {
        setOutput(decodeURIComponent(escape(atob(input))));
      }
    } catch {
      setOutput('Error: Invalid input');
    }
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">Base64 Encode / Decode</h3>
      <div className="util-controls">
        <button className={`btn btn-sm ${mode === 'encode' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('encode')}>Encode</button>
        <button className={`btn btn-sm ${mode === 'decode' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('decode')}>Decode</button>
      </div>
      <textarea className="util-textarea" placeholder="Input text..." value={input} onChange={(e) => setInput(e.target.value)} rows={8} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={convert}>Convert</button>
        <CopyButton text={output} />
        <button className="btn btn-sm btn-secondary" onClick={() => { setInput(''); setOutput(''); }}><Trash2 size={12} /> Clear</button>
      </div>
      <textarea className="util-textarea output" value={output} readOnly rows={8} placeholder="Output..." />
    </div>
  );
};

/* ─── JWT Debugger ─── */
const JwtTool: React.FC = () => {
  const [token, setToken] = useState('');
  const [decoded, setDecoded] = useState<{ header: string; payload: string; signature: string } | null>(null);
  const [error, setError] = useState('');

  const decode = () => {
    setError('');
    try {
      const parts = token.trim().split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT: must have 3 parts');
      const header = JSON.stringify(JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'))), null, 2);
      const payload = JSON.stringify(JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))), null, 2);
      setDecoded({ header, payload, signature: parts[2] });
    } catch (e) {
      setError(String(e));
      setDecoded(null);
    }
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">JWT Debugger</h3>
      <textarea className="util-textarea" placeholder="Paste JWT token here..." value={token} onChange={(e) => setToken(e.target.value)} rows={4} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={decode}>Decode</button>
        <button className="btn btn-sm btn-secondary" onClick={() => { setToken(''); setDecoded(null); setError(''); }}><Trash2 size={12} /> Clear</button>
      </div>
      {error && <div className="util-error">{error}</div>}
      {decoded && (
        <div className="jwt-result">
          <div className="jwt-section">
            <div className="jwt-section-label header">HEADER <span>Algorithm & Token Type</span></div>
            <pre className="jwt-pre header">{decoded.header}</pre>
          </div>
          <div className="jwt-section">
            <div className="jwt-section-label payload">PAYLOAD <span>Data</span></div>
            <pre className="jwt-pre payload">{decoded.payload}</pre>
          </div>
          <div className="jwt-section">
            <div className="jwt-section-label signature">SIGNATURE</div>
            <pre className="jwt-pre signature">{decoded.signature}</pre>
          </div>
        </div>
      )}
    </div>
  );
};

/* ─── JSON Formatter ─── */
const JsonTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');

  const format = (indent: number) => {
    setError('');
    try {
      const parsed = JSON.parse(input);
      setOutput(JSON.stringify(parsed, null, indent));
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">JSON Formatter & Validator</h3>
      <textarea className="util-textarea" placeholder="Paste JSON here..." value={input} onChange={(e) => setInput(e.target.value)} rows={10} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={() => format(2)}>Format (2 spaces)</button>
        <button className="btn btn-sm btn-secondary" onClick={() => format(4)}>4 spaces</button>
        <button className="btn btn-sm btn-secondary" onClick={() => format(0)}>Minify</button>
        <CopyButton text={output} />
        <button className="btn btn-sm btn-secondary" onClick={() => { setInput(''); setOutput(''); setError(''); }}><Trash2 size={12} /> Clear</button>
      </div>
      {error && <div className="util-error">{error}</div>}
      {output && <textarea className="util-textarea output" value={output} readOnly rows={10} />}
    </div>
  );
};

/* ─── String ↔ Byte ─── */
const StringByteTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [mode, setMode] = useState<'str-to-byte' | 'byte-to-str'>('str-to-byte');
  const [format, setFormat] = useState<'hex' | 'decimal' | 'binary'>('hex');

  const convert = () => {
    try {
      if (mode === 'str-to-byte') {
        const bytes = new TextEncoder().encode(input);
        if (format === 'hex') setOutput(Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join(' '));
        else if (format === 'decimal') setOutput(Array.from(bytes).join(' '));
        else setOutput(Array.from(bytes).map(b => b.toString(2).padStart(8, '0')).join(' '));
      } else {
        let bytes: number[];
        if (format === 'hex') bytes = input.trim().split(/\s+/).map(h => parseInt(h, 16));
        else if (format === 'decimal') bytes = input.trim().split(/\s+/).map(Number);
        else bytes = input.trim().split(/\s+/).map(b => parseInt(b, 2));
        setOutput(new TextDecoder().decode(new Uint8Array(bytes)));
      }
    } catch {
      setOutput('Error: Invalid input');
    }
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">String ↔ Byte Converter</h3>
      <div className="util-controls">
        <button className={`btn btn-sm ${mode === 'str-to-byte' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('str-to-byte')}>String → Bytes</button>
        <button className={`btn btn-sm ${mode === 'byte-to-str' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('byte-to-str')}>Bytes → String</button>
        <span className="util-separator">|</span>
        <button className={`btn btn-sm ${format === 'hex' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setFormat('hex')}>Hex</button>
        <button className={`btn btn-sm ${format === 'decimal' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setFormat('decimal')}>Decimal</button>
        <button className={`btn btn-sm ${format === 'binary' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setFormat('binary')}>Binary</button>
      </div>
      <textarea className="util-textarea" placeholder="Input..." value={input} onChange={(e) => setInput(e.target.value)} rows={6} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={convert}>Convert</button>
        <CopyButton text={output} />
      </div>
      <textarea className="util-textarea output" value={output} readOnly rows={6} placeholder="Output..." />
    </div>
  );
};

/* ─── URL Encode/Decode ─── */
const UrlEncodeTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [mode, setMode] = useState<'encode' | 'decode'>('encode');

  const convert = () => {
    try {
      setOutput(mode === 'encode' ? encodeURIComponent(input) : decodeURIComponent(input));
    } catch {
      setOutput('Error: Invalid input');
    }
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">URL Encode / Decode</h3>
      <div className="util-controls">
        <button className={`btn btn-sm ${mode === 'encode' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('encode')}>Encode</button>
        <button className={`btn btn-sm ${mode === 'decode' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMode('decode')}>Decode</button>
      </div>
      <textarea className="util-textarea" placeholder="Input text..." value={input} onChange={(e) => setInput(e.target.value)} rows={6} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={convert}>Convert</button>
        <CopyButton text={output} />
      </div>
      <textarea className="util-textarea output" value={output} readOnly rows={6} placeholder="Output..." />
    </div>
  );
};

/* ─── Hash Generator ─── */
const HashTool: React.FC = () => {
  const [input, setInput] = useState('');
  const [hashes, setHashes] = useState<{ algo: string; hash: string }[]>([]);

  const generate = async () => {
    const enc = new TextEncoder();
    const data = enc.encode(input);
    const results: { algo: string; hash: string }[] = [];
    for (const algo of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512']) {
      const buf = await crypto.subtle.digest(algo, data);
      const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
      results.push({ algo, hash: hex });
    }
    setHashes(results);
  };

  return (
    <div className="util-panel">
      <h3 className="util-title">Hash Generator</h3>
      <textarea className="util-textarea" placeholder="Input text..." value={input} onChange={(e) => setInput(e.target.value)} rows={4} />
      <div className="util-actions">
        <button className="btn btn-primary" onClick={generate}>Generate Hashes</button>
      </div>
      {hashes.length > 0 && (
        <div className="hash-results">
          {hashes.map((h) => (
            <div key={h.algo} className="hash-row">
              <span className="hash-algo">{h.algo}</span>
              <code className="hash-value">{h.hash}</code>
              <CopyButton text={h.hash} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
