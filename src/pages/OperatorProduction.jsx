import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../services/authContext';
import { homePage, operatorGroup } from '../utils/operatorAccess';
import ProductionLineDashboard from '../components/ProductionLineDashboard';

export default function OperatorProduction() {
  const { user } = useAuth();
  const { group, lineId } = useParams();
  const access = operatorGroup(user?.role, user?.username);
  const line = access?.key === group ? access.lines.find(([id]) => id === lineId)?.[1] : null;
  if (!line) return <Navigate to={homePage(user?.role, user?.username)} replace />;
  return <ProductionLineDashboard key={line} line={line} title={line} operatorView />;
}
