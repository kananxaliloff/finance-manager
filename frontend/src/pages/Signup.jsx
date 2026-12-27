import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, UserPlus, Wallet, AlertCircle, Loader2 } from 'lucide-react';
import { apiRequest } from '../api/client';

export default function Signup() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSignup = async (event) => {
    event.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please fill in all required fields.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      await apiRequest('/api/v1/auth/register', {
        method: 'POST',
        auth: false,
        body: { email: trimmedEmail, password },
      });

      navigate('/login');
    } catch (err) {
      setError(err.message || 'Failed to create account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card animate-fade-in">
        <div className="auth-header">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true">
              <Wallet size={18} />
            </span>
            <span className="brand-title">Finance Manager</span>
          </div>
          <h1>Create Account</h1>
          <p>Start separating your actual balances from assigned goals</p>
        </div>

        {error && (
          <div className="error-banner" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSignup} className="auth-form" noValidate>
          <div className="form-field">
            <label htmlFor="signup-email" className="field-label">
              Email Address
            </label>
            <div className="input-icon-wrap">
              <span className="input-icon" aria-hidden="true">
                <Mail size={16} />
              </span>
              <input
                id="signup-email"
                type="email"
                className="input input-with-icon"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-password" className="field-label">
              Password
            </label>
            <div className="input-icon-wrap">
              <span className="input-icon" aria-hidden="true">
                <Lock size={16} />
              </span>
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                className="input input-with-icon input-with-right-icon"
                placeholder="Create a password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button
                type="button"
                className="input-icon-right"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="signup-confirm" className="field-label">
              Confirm Password
            </label>
            <div className="input-icon-wrap">
              <span className="input-icon" aria-hidden="true">
                <Lock size={16} />
              </span>
              <input
                id="signup-confirm"
                type={showConfirmPassword ? 'text' : 'password'}
                className="input input-with-icon input-with-right-icon"
                placeholder="Repeat your password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
              <button
                type="button"
                className="input-icon-right"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              >
                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Creating Account…
              </>
            ) : (
              <>
                Sign Up
                <UserPlus size={16} />
              </>
            )}
          </button>
        </form>

        <div className="auth-footer">
          Already have an account?{' '}
          <Link to="/login" className="auth-link">
            Sign in instead
          </Link>
        </div>
      </div>
    </div>
  );
}
