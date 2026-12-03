export function readMfaChallenge(data) {
  if (!/^[a-f0-9]{64}$/.test(data?.challengeToken || '') || !Number.isFinite(Date.parse(data?.expiresAt))) {
    throw new Error('The verification request could not be started. Please try again.');
  }
  return { challengeToken: data.challengeToken, expiresAt: data.expiresAt };
}

export function readLoginResult(data) {
  if (data?.mfaRequired === true) return { mfaRequired: true, ...readMfaChallenge(data) };
  if (!data?.user?.username || !data.user.role) throw new Error('The login service returned an invalid response. Please try again.');
  return data.user;
}

export function mfaProof(values, recovery = false) {
  if (recovery) {
    const recoveryCode = String(values.recoveryCode || '').trim();
    if (!/^(?:[a-f0-9]{24}|[a-f0-9]{6}(?:-[a-f0-9]{6}){3})$/i.test(recoveryCode)) throw new Error('Enter a complete recovery code.');
    return { recoveryCode };
  }
  const code = String(values.code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit authenticator code.');
  return { code };
}

export function recoveryCodeText(username, codes) {
  return `Ruhanex recovery codes\nAccount: ${username}\n\nKeep these codes private. Each code can be used once instead of an authenticator code.\n\n${codes.join('\n')}\n`;
}
