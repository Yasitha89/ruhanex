export const OPERATOR_GROUPS = {
  'Glaze Operator': { key: 'glaze', lines: [['gl1', 'Glaze Line 1'], ['gl2', 'Glaze Line 2'], ['gl3', 'Glaze Line 3']] },
  'Kiln Operator': { key: 'kiln', lines: [['kiln1', 'Kiln 1'], ['kiln2', 'Kiln 2'], ['kiln3', 'Kiln 3']] },
  'Keda Operator': { key: 'keda', lines: [['keda1', 'Keda 1'], ['keda2', 'Keda 2'], ['keda3', 'Keda 3']] },
};
export const operatorGroup = (role, username) => {
  const group = OPERATOR_GROUPS[role];
  if (!group) return undefined;
  const match = /^(glaze|kiln|keda)([1-3])$/.exec(String(username || '').trim().toLowerCase());
  if (!match) return group;
  const id = match[1] === 'glaze' ? `gl${match[2]}` : `${match[1]}${match[2]}`;
  return { ...group, singleLine: true, lines: match[1] === group.key ? group.lines.filter(([lineId]) => lineId === id) : [] };
};
export const operatorPath = (group, id) => `/operator/${group}/${id}`;
export const homePage = (role, username) => {
  const group = operatorGroup(role, username);
  return group ? group.lines.length ? operatorPath(group.key, group.lines[0][0]) : '/profile' : '/dashboard';
};
