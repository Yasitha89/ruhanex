import { useState } from "react";
import { useAuth } from "../services/authContext";
import { Alert, Form, Input, Button, Typography } from "antd";
import { UserOutlined, LockOutlined } from "@ant-design/icons";
import { Navigate, useNavigate } from "react-router-dom";
import { homePage } from '../utils/operatorAccess';
import { mfaProof } from '../utils/mfa';
import MfaProofFields from '../components/MfaProofFields';
import useMfaExpiry from '../hooks/useMfaExpiry';
import '../components/MfaSettings.css';

const { Title } = Typography;

export default function Login() {
  const navigate = useNavigate();

  const { user, login, completeMfaLogin, loading: sessionLoading } = useAuth();
  const [passwordForm] = Form.useForm();
  const [challenge, setChallenge] = useState(null);
  const [recovery, setRecovery] = useState(false);
  const expired = useMfaExpiry(challenge?.expiresAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const onFinish = async ({username,password}) => {
    setBusy(true); setError('');
    try {
      const account = await login(username.trim(),password);
      passwordForm.setFieldsValue({ password: undefined });
      if (account.mfaRequired) { setChallenge(account); setRecovery(false); return; }
      navigate(account.mustChangePassword ? '/profile' : homePage(account.role, account.username), {replace:true});
    } catch(err) { setError(err.response?.data?.error || err.message || 'Unable to sign in.'); }
    finally { setBusy(false); }
  };
  const finishVerification = async values => {
    if (expired) return;
    setBusy(true); setError('');
    try {
      const account = await completeMfaLogin({ challengeToken: challenge.challengeToken, ...mfaProof(values, recovery) });
      setChallenge(null);
      navigate(account.mustChangePassword ? '/profile' : homePage(account.role, account.username), { replace: true });
    } catch (err) { setError(err.response?.data?.error || err.message || 'Unable to verify your code.'); }
    finally { setBusy(false); }
  };
  if (user) return <Navigate to={user.mustChangePassword ? '/profile' : homePage(user.role, user.username)} replace />;
  return <div style={styles.container}><div style={styles.glassCard}>
    <img src="/logo.png" alt="Company Logo" style={styles.logo} />
    <Title level={3} style={{color:'#fff',textAlign:'center'}}>Ruhanex Technology</Title>
    {challenge && <Typography.Paragraph style={{ color: '#e2e8f0' }}>
      {recovery ? 'Enter one of your saved recovery codes.' : 'Enter the six-digit code from your authenticator app.'}
    </Typography.Paragraph>}
    {error && <Alert type="error" showIcon title={error} style={{marginBottom:16}} />}
    {challenge ? <Form key="verification" layout="vertical" onFinish={finishVerification} disabled={busy || expired}
      requiredMark={false} className="mfa-login-form">
      {expired && <Alert type="info" showIcon title="Verification expired. Go back and sign in again." style={{ marginBottom: 16 }} />}
      <MfaProofFields recovery={recovery} onRecoveryChange={setRecovery} disabled={busy || expired} autoFocus />
      <Button type="primary" htmlType="submit" block disabled={expired} loading={busy} style={{ minHeight: 44 }}>Verify and sign in</Button>
      <Button block disabled={busy} style={{ minHeight: 44, marginTop: 12 }} onClick={() => { setChallenge(null); setError(''); setRecovery(false); }}>Back to login</Button>
    </Form> : <Form key="password" form={passwordForm} layout="vertical" onFinish={onFinish} disabled={busy || sessionLoading}>
      <Form.Item name="username" rules={[{required:true}]}><Input prefix={<UserOutlined />} placeholder="Username" autoComplete="username" style={styles.input} /></Form.Item>
      <Form.Item name="password" rules={[{required:true}]}><Input.Password prefix={<LockOutlined />} placeholder="Password" autoComplete="current-password" style={styles.input} /></Form.Item>
      <Button type="primary" htmlType="submit" block loading={busy || sessionLoading} style={{height:42,fontWeight:'bold'}}>Login</Button>
    </Form>}
  </div></div>;
}
const styles={
  container:{height:'100dvh',minHeight:0,overflowY:'auto',width:'100%',display:'flex',flexDirection:'column',alignItems:'center',padding:'24px 16px',boxSizing:'border-box',background:'linear-gradient(135deg, #0f172a, #1e293b, #0f172a)'},
  glassCard:{width:'100%',maxWidth:380,boxSizing:'border-box',flexShrink:0,marginBlock:'auto',padding:'28px 24px',borderRadius:20,background:'rgba(255, 255, 255, 0.08)',backdropFilter:'blur(15px)',WebkitBackdropFilter:'blur(15px)',border:'1px solid rgba(255,255,255,0.2)',boxShadow:'0 8px 32px rgba(0,0,0,0.3)'},
  logo:{width:90,height:90,borderRadius:'50%',objectFit:'cover',display:'block',margin:'0 auto 15px',border:'2px solid rgba(255,255,255,0.4)'},
  input:{height:44,fontSize:16},
};
