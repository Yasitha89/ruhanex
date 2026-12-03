import { Button, Form, Input } from 'antd';

export default function MfaProofFields({ recovery = false, onRecoveryChange, disabled = false, autoFocus = false }) {
  const form = Form.useFormInstance();
  return <>
    {recovery ? <Form.Item key="recovery" name="recoveryCode" label="Recovery code" rules={[
      { required: true, message: 'Enter one of your saved recovery codes.' },
      { pattern: /^(?:[a-f0-9]{24}|[a-f0-9]{6}(?:-[a-f0-9]{6}){3})$/i, message: 'Enter the complete recovery code.' },
    ]} normalize={value => value.trim()}>
      <Input autoFocus={autoFocus} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="xxxxxx-xxxxxx-xxxxxx-xxxxxx" maxLength={27} size="large" style={{ fontSize: 16, minHeight: 44 }} />
    </Form.Item> : <Form.Item key="totp" name="code" label="Authenticator code" rules={[
      { required: true, message: 'Enter the code from your authenticator app.' },
      { pattern: /^\d{6}$/, message: 'Enter all six digits.' },
    ]} getValueFromEvent={event => event.target.value.replace(/\D/g, '').slice(0, 6)}>
      <Input autoFocus={autoFocus} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={12}
        size="large" style={{ fontSize: 22, letterSpacing: '0.2em', minHeight: 48 }} />
    </Form.Item>}
    {onRecoveryChange && <Button type="link" disabled={disabled} style={{ padding: '0 0 12px', height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}
      onClick={() => { form.resetFields(['code', 'recoveryCode']); onRecoveryChange(!recovery); }}>
      {recovery ? 'Use an authenticator code instead' : 'Use a recovery code instead'}
    </Button>}
  </>;
}
