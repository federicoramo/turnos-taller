import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { consumeMagicLink } from '../api';
import { useAuth } from '../AuthContext';

export function MagicLinkPage() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { loginWithMagicLink } = useAuth();

  useEffect(() => {
    const token = searchParams.get('token');
    if (!token) {
      setError('Token no proporcionado');
      setLoading(false);
      return;
    }

    const consume = async () => {
      try {
        await loginWithMagicLink(token);
        setMessage('¡Sesión iniciada correctamente! Redirigiendo a tus turnos...');
        setTimeout(() => {
          window.location.href = '/mi-turno';
        }, 1500);
      } catch (err) {
        if (err.response?.status === 401) {
          setError('El enlace ha expirado o ya fue utilizado. Solicitá uno nuevo.');
        } else {
          setError('Error al iniciar sesión. Por favor, intentá de nuevo.');
        }
      } finally {
        setLoading(false);
      }
    };

    consume();
  }, [searchParams, loginWithMagicLink]);

  if (loading) {
    return (
      <div className="app auth-page">
        <div className="card loading">
          <div className="spinner"></div>
          <p>Verificando tu enlace...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app auth-page">
      <div className="card">
        {error ? (
          <>
            <div className="error-icon">✕</div>
            <h2>Error</h2>
            <p>{error}</p>
            <Link to="/" className="btn-primary">Volver al inicio</Link>
          </>
        ) : (
          <>
            <div className="success-icon">✓</div>
            <h2>¡Bienvenido!</h2>
            <p>{message}</p>
          </>
        )}
      </div>
    </div>
  );
}