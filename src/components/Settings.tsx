import React, { useState, useEffect } from 'react';
import { useAppStore } from '../store';
import { invoke } from '@tauri-apps/api/core';
import {
  Key, Cpu, Eye, EyeOff, Check, AlertCircle, Loader2, Sparkles,
  Cloud, LogOut, RefreshCw,
} from 'lucide-react';

const GROQ_MODELS = [
  { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', desc: 'Best balance of speed and quality' },
  { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant', desc: 'Fastest, great for simple queries' },
  { id: 'llama-3.3-70b-specdec', label: 'Llama 3.3 70B SpecDec', desc: 'High accuracy, speculative decoding' },
  { id: 'gemma2-9b-it', label: 'Gemma 2 9B IT', desc: 'Google model, good for structured output' },
  { id: 'mixtral-8x7b-32768', label: 'Mixtral 8x7B', desc: 'Large context window (32k tokens)' },
];

export const SettingsPanel: React.FC = () => {
  const { groqApiKey, aiModel, saveSettings, googleAuth, googleSyncing, googleSyncError, googleLastSync, googleLogin, googleLogout, googleSyncPush, googleSyncPull } = useAppStore();

  const [keyInput, setKeyInput] = useState(groqApiKey);
  const [modelInput, setModelInput] = useState(aiModel);
  const [showKey, setShowKey] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Sync if store changes externally
  useEffect(() => { setKeyInput(groqApiKey); }, [groqApiKey]);
  useEffect(() => { setModelInput(aiModel); }, [aiModel]);

  const handleSave = () => {
    saveSettings({ groqApiKey: keyInput.trim(), aiModel: modelInput });
    setSaved(true);
    setTestResult(null);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleTest = async () => {
    const key = keyInput.trim();
    if (!key) { setTestResult({ ok: false, msg: 'Please enter an API key first.' }); return; }
    setTestLoading(true);
    setTestResult(null);
    try {
      const result = await invoke<string>('ai_generate_query', {
        prompt: 'Reply with only the word: OK',
        dbType: 'mysql',
        context: 'Test connection',
        conversation: [],
        apiKey: key,
      });
      setTestResult({ ok: true, msg: `Connection successful! Model responded: "${result.slice(0, 60)}${result.length > 60 ? '…' : ''}"` });
    } catch (e) {
      setTestResult({ ok: false, msg: String(e) });
    }
    setTestLoading(false);
  };

  const isDirty = keyInput.trim() !== groqApiKey || modelInput !== aiModel;

  return (
    <div className="settings-panel">
      <div className="settings-header">
        <h2 className="settings-title">Settings</h2>
        <p className="settings-subtitle">Configure DataDeck preferences and integrations</p>
      </div>

      <div className="settings-body">
        {/* Google Account & Sync Section */}
        <section className="settings-section">
          <div className="settings-section-header">
            <Cloud size={16} style={{ color: '#4285f4' }} />
            <h3 className="settings-section-title">Google Account & Cloud Sync</h3>
          </div>
          <p className="settings-section-desc">
            Sign in with Google to backup your connections, saved queries, and settings to Google Drive. Sync happens automatically in the background whenever you save.
          </p>

          {googleAuth ? (
            <div className="google-account-card">
              <div className="google-account-info">
                {googleAuth.picture ? (
                  <img src={googleAuth.picture} alt="" className="google-avatar" referrerPolicy="no-referrer" />
                ) : (
                  <div className="google-avatar-placeholder">{googleAuth.name?.charAt(0) || '?'}</div>
                )}
                <div className="google-account-details">
                  <div className="google-account-name">{googleAuth.name}</div>
                  <div className="google-account-email">{googleAuth.email}</div>
                  {googleLastSync && (
                    <div className="google-sync-status">
                      <Check size={10} /> Last synced: {new Date(googleLastSync).toLocaleTimeString()}
                    </div>
                  )}
                  {googleSyncing && (
                    <div className="google-sync-status syncing">
                      <Loader2 size={10} className="loading-spinner" /> Syncing...
                    </div>
                  )}
                </div>
              </div>
              {googleSyncError && (
                <div className="settings-test-result err" style={{ marginTop: 8 }}>
                  <AlertCircle size={13} />
                  <span>{googleSyncError}</span>
                </div>
              )}
              <div className="google-account-actions">
                <button className="btn btn-secondary btn-sm" onClick={googleSyncPull} disabled={googleSyncing}>
                  <RefreshCw size={12} /> Pull from Drive
                </button>
                <button className="btn btn-secondary btn-sm" onClick={googleSyncPush} disabled={googleSyncing}>
                  <Cloud size={12} /> Push to Drive
                </button>
                <button className="btn btn-danger-outline btn-sm" onClick={googleLogout}>
                  <LogOut size={12} /> Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="google-login-area">
              <button
                className="btn-google-login"
                onClick={async () => {
                  setLoginLoading(true);
                  try { await googleLogin(); } catch {}
                  setLoginLoading(false);
                }}
                disabled={loginLoading}
              >
                {loginLoading ? (
                  <Loader2 size={16} className="loading-spinner" />
                ) : (
                  <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                )}
                {loginLoading ? 'Signing in...' : 'Sign in with Google'}
              </button>
              {googleSyncError && (
                <div className="settings-test-result err" style={{ marginTop: 8 }}>
                  <AlertCircle size={13} />
                  <span>{googleSyncError}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* AI Settings Section */}
        <section className="settings-section">
          <div className="settings-section-header">
            <Sparkles size={16} style={{ color: 'var(--accent-purple)' }} />
            <h3 className="settings-section-title">AI Assistant</h3>
          </div>
          <p className="settings-section-desc">
            DataDeck uses the <a href="https://groq.com" className="settings-link" target="_blank" rel="noreferrer">Groq API</a> to power the AI query assistant.
            Get a free API key at <strong>console.groq.com</strong>.
          </p>

          <div className="settings-field">
            <label className="settings-label">
              <Key size={12} /> Groq API Key
            </label>
            <div className="settings-input-row">
              <div className="settings-apikey-wrapper">
                <input
                  type={showKey ? 'text' : 'password'}
                  className="settings-input"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="gsk_..."
                  spellCheck={false}
                  autoComplete="off"
                />
                <button
                  className="settings-eye-btn"
                  onClick={() => setShowKey(!showKey)}
                  title={showKey ? 'Hide key' : 'Show key'}
                >
                  {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            {keyInput && (
              <span className="settings-field-hint">
                {keyInput.startsWith('gsk_') ? '✓ Key format looks valid' : '⚠ Groq keys usually start with gsk_'}
              </span>
            )}
          </div>

          <div className="settings-field">
            <label className="settings-label">
              <Cpu size={12} /> AI Model
            </label>
            <div className="settings-model-grid">
              {GROQ_MODELS.map((m) => (
                <button
                  key={m.id}
                  className={`settings-model-card${modelInput === m.id ? ' selected' : ''}`}
                  onClick={() => setModelInput(m.id)}
                >
                  <div className="settings-model-name">{m.label}</div>
                  <div className="settings-model-desc">{m.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {testResult && (
            <div className={`settings-test-result ${testResult.ok ? 'ok' : 'err'}`}>
              {testResult.ok ? <Check size={13} /> : <AlertCircle size={13} />}
              <span>{testResult.msg}</span>
            </div>
          )}

          <div className="settings-actions">
            <button
              className="btn btn-secondary"
              onClick={handleTest}
              disabled={testLoading || !keyInput.trim()}
            >
              {testLoading ? <Loader2 size={13} className="loading-spinner" /> : <Sparkles size={13} />}
              {testLoading ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={!isDirty && !saved}
            >
              {saved ? <><Check size={13} /> Saved!</> : 'Save Settings'}
            </button>
          </div>
        </section>

        {/* About Section */}
        <section className="settings-section">
          <div className="settings-section-header">
            <h3 className="settings-section-title" style={{ fontSize: 13 }}>About</h3>
          </div>
          <div className="settings-about">
            <div className="settings-about-row"><span>Version</span><span>1.0.0</span></div>
            <div className="settings-about-row"><span>Tauri</span><span>v2</span></div>
            <div className="settings-about-row"><span>AI Provider</span><span>Groq</span></div>
            <div className="settings-about-row"><span>Selected Model</span><span style={{ color: 'var(--accent-purple)', fontFamily: 'monospace', fontSize: 11 }}>{aiModel}</span></div>
          </div>
        </section>
      </div>
    </div>
  );
};
