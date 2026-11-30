export const OPERATOR_GROUPS = {
  'Glaze Operator': { key: 'glaze', lines: [['gl1', 'Glaze Line 1'], ['gl2', 'Glaze Line 2'], ['gl3', 'Glaze Line 3']] },
  'Kiln Operator': { key: 'kiln', lines: [['kiln1', 'Kiln 1'], ['kiln2', 'Kiln 2'], ['kiln3', 'Kiln 3']] },
  'Keda Operator': { key: 'keda', lines: [['keda1', 'Keda 1'], ['keda2', 'Keda 2'], ['keda3', 'Keda 3']] },
};
export const operatorGroup = role => OPERATOR_GROUPS[role];
export const operatorPath = (group, id) => `/operator/${group}/${id}`;
export const homePage = role => {
  const group = operatorGroup(role);
  return group ? operatorPath(group.key, group.lines[0][0]) : '/dashboard';
};
