import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { staffLogin } from '../api';
import { useAuth } from '../AuthContext';

export function StaffLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { loginStaff: doLogin, staffUser } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await doLogin(email, password);
      navigate('/staff');
    } catch (err) {
      if (err.response?.status === 401) {
        setError('Email o contraseña incorrectos');
      } else {
        setError('Error al iniciar sesión. Por favor, intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  };

  // Redirect if already logged in
  if (staffUser) {
    return <Navigate to="/staff" replace />;
  }

  return (
    <div className="app auth-page">
      <div className="card">
        <h2>Acceso Staff</h2>
        <form onSubmit={handleSubmit} className="form">
          {error && <p className="error">{error}</p>}
          <div className="form-group">
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          <div className="form-group">
            <label>Contraseña</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Ingresando...' : 'Entrar'}
          </button>
        </form>
        <p className="text-center">
          <a href="/">← Volver al sitio público</a>
        </p>
      </div>
    </div>
  );
}