import { useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Form, Input, Modal, QRCode, Space, Spin, Tag, Typography, message } from 'antd';
import { beginMfaSetup, confirmMfaSetup, getMfaStatus } from '../api/authApi';
import { useAuth } from '../services/authContext';
import { mfaProof, readMfaChallenge, recoveryCodeText } from '../utils/mfa';
import useMfaExpiry from '../hooks/useMfaExpiry';
import MfaProofFields from './MfaProofFields';
import './MfaSettings.css';

export default function MfaSettings({ user }) {
  const { clearSession } = useAuth();
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [setup, setSetup] = useState(null);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [saved, setSaved] = useState(false);
  const [passwordForm] = Form.useForm();
  const expired = useMfaExpiry(setup?.expiresAt);

  useEffect(() => {
    let active = true;
    getMfaStatus().then(data => {
      if (!data.mfa || typeof data.mfa.enabled !== 'boolean') throw new Error('Invalid authenticator settings response.');
      if (active) { setStatus(data.mfa); setLoadError(''); }
    }).catch(() => { if (active) setLoadError('Authenticator settings could not be loaded.'); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    if (!recoveryCodes) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [recoveryCodes]);

  const close = () => { setOpen(false); setSetup(null); setError(''); setRecoveryMode(false); passwordForm.resetFields(); };
  const handleError = err => {
    if (err.response?.status === 401) {
      message.warning('Your session ended. Sign in again to continue authenticator setup.'); clearSession(); return;
    }
    setError(err.response?.data?.error || err.message || 'Authenticator setup could not be completed.');
  };
  const begin = async values => {
    setBusy(true); setError('');
    try {
      const data = await beginMfaSetup({ currentPassword: values.currentPassword, ...(status.enabled ? mfaProof(values, recoveryMode) : {}) });
      const challenge = readMfaChallenge(data);
      if (!/^[A-Z2-7]{16,128}$/.test(data.manualKey || '') || typeof data.otpauthUri !== 'string' || !data.otpauthUri.startsWith('otpauth://totp/')) {
        throw new Error('The authenticator setup could not be started. Please try again.');
      }
      passwordForm.resetFields();
      setSetup({ ...challenge, manualKey: data.manualKey, otpauthUri: data.otpauthUri });
    } catch (err) { handleError(err); }
    finally { setBusy(false); }
  };
  const confirm = async values => {
    if (expired || Date.parse(setup.expiresAt) <= Date.now()) { setError('Setup expired. Close this window and start again.'); return; }
    setBusy(true); setError('');
    try {
      const data = await confirmMfaSetup({ challengeToken: setup.challengeToken, ...mfaProof(values) });
      if (data.mfaEnabled !== true || !Array.isArray(data.recoveryCodes) || data.recoveryCodes.length !== 10 ||
        data.recoveryCodes.some(code => !/^[a-f0-9]{6}(?:-[a-f0-9]{6}){3}$/i.test(code))) {
        throw new Error('Recovery codes could not be displayed. Sign in again with your authenticator and replace it to create new recovery codes.');
      }
      setRecoveryCodes(data.recoveryCodes); setSetup(null); setSaved(false);
    } catch (err) { handleError(err); }
    finally { setBusy(false); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([recoveryCodeText(user.username, recoveryCodes)], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'ruhanex-recovery-codes.txt'; document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(recoveryCodeText(user.username, recoveryCodes)); message.success('Recovery codes copied. Store them securely.'); }
    catch { message.info('Copy is unavailable here. Select and copy the codes below, or use Download.'); }
  };

  return <Card title="Authenticator" size="small" className="mfa-settings">
    {loadError ? <Alert type="warning" showIcon title={loadError}
      action={<Button onClick={() => { setLoadError(''); setStatus(null); setRevision(value => value + 1); }}>Retry</Button>} /> : !status ? <Spin aria-label="Loading authenticator settings" /> : <>
      <Tag color={status.enabled ? 'green' : 'default'}>{status.enabled ? 'MFA enabled' : 'MFA not enabled'}</Tag>
      <Typography.Paragraph style={{ marginTop: 12 }}>
        {status.enabled ? 'Sign-in requires your password and an authenticator or recovery code. MFA cannot be disabled.' :
          'Add a six-digit authenticator code to protect your account. Enrollment is optional. Once enabled, MFA cannot be disabled.'}
      </Typography.Paragraph>
      {status.enabled && <Typography.Paragraph type="secondary">Unused recovery codes: {status.recoveryCodesRemaining ?? '—'}</Typography.Paragraph>}
      <Button type={status.enabled ? 'default' : 'primary'} className="mfa-touch-button" onClick={() => { setError(''); setOpen(true); }}>
        {status.enabled ? 'Replace authenticator' : 'Enable authenticator'}
      </Button>
    </>}

    <Modal open={open} title={recoveryCodes ? 'Save your recovery codes' : status?.enabled ? 'Replace authenticator' : 'Enable authenticator'}
      footer={null} width={560} style={{ top: 20 }} className="mfa-dialog"
      closable={!busy && !recoveryCodes} keyboard={!busy && !recoveryCodes} maskClosable={false} onCancel={close} destroyOnHidden>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      {recoveryCodes ? <>
        <Alert type="success" showIcon title="MFA is enabled" description="Save these codes now. They are shown only once, and each can be used for one sign-in." />
        <Typography.Paragraph style={{ marginTop: 12 }}>Keep them in a secure place. You will need to sign in again after saving.</Typography.Paragraph>
        <div className="mfa-recovery-codes" aria-label="Recovery codes">{recoveryCodes.map(code => <code key={code}>{code}</code>)}</div>
        <Space wrap style={{ marginBlock: 16 }}>
          <Button className="mfa-touch-button" onClick={download}>Download codes</Button>
          <Button className="mfa-touch-button" onClick={copy}>Copy codes</Button>
        </Space>
        <Checkbox checked={saved} onChange={event => setSaved(event.target.checked)}>I have saved my recovery codes securely.</Checkbox>
        <Button type="primary" block className="mfa-touch-button" style={{ marginTop: 20 }} disabled={!saved} onClick={clearSession}>Finish and sign in</Button>
      </> : setup ? <>
        <Typography.Paragraph>Scan this QR code with Google Authenticator or another authenticator app.</Typography.Paragraph>
        <div className="mfa-qr"><QRCode type="svg" value={setup.otpauthUri} size={200} bgColor="#fff" color="#000" marginSize={4} /></div>
        <Typography.Paragraph>Using this phone? Copy the setup key below and add a time-based account named <strong>Ruhanex: {user.username}</strong> in your authenticator app.</Typography.Paragraph>
        <div className="mfa-manual-key"><Typography.Text code copyable={{ text: setup.manualKey }}>{setup.manualKey}</Typography.Text></div>
        {status.enabled && <Typography.Paragraph type="secondary" style={{ marginTop: 12 }}>Your existing authenticator stays active until you confirm the new one.</Typography.Paragraph>}
        {expired && <Alert type="info" showIcon title="Setup expired. Close this window and start again." style={{ marginBlock: 16 }} />}
        <Form key="confirm" layout="vertical" onFinish={confirm} disabled={busy || expired} preserve={false} clearOnDestroy>
          <MfaProofFields />
          <Button type="primary" block htmlType="submit" className="mfa-touch-button" disabled={expired} loading={busy}>Confirm and enable MFA</Button>
        </Form>
      </> : <>
        <Alert type="info" showIcon title={status?.enabled ? 'Verify your identity before replacing your authenticator.' : 'Once enabled, MFA cannot be disabled.'} style={{ marginBottom: 16 }} />
        <Form key="begin" form={passwordForm} layout="vertical" onFinish={begin} disabled={busy} preserve={false} clearOnDestroy>
          <Form.Item name="currentPassword" label="Current password" rules={[{ required: true, message: 'Enter your current password.' }]}>
            <Input.Password autoComplete="current-password" maxLength={128} size="large" style={{ fontSize: 16, minHeight: 44 }} />
          </Form.Item>
          {status?.enabled && <MfaProofFields recovery={recoveryMode} onRecoveryChange={setRecoveryMode} disabled={busy} />}
          <Button type="primary" block htmlType="submit" className="mfa-touch-button" loading={busy}>Continue</Button>
        </Form>
      </>}
    </Modal>
  </Card>;
}
