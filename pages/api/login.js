// Mocked login API route for Next.js (Pages Router)
// Accepts POST with JSON: { email, senha } (or { email, password })
// Returns 200 with user info on success, 401 with error on failure.

export default function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ ok: false, message: 'Method Not Allowed' });
  }

  try {
    const body = req.body || {};
    const { email } = body;
    const senha = body.senha ?? body.password;

    const MOCK_EMAIL = process.env.MOCK_EMAIL || 'BxConsultoria@gmail.com';
    const MOCK_PASSWORD = process.env.MOCK_PASSWORD || '123456';

    if (typeof email !== 'string' || typeof senha !== 'string') {
      return res.status(400).json({ ok: false, message: 'Parâmetros inválidos' });
    }

    if (email.trim() === MOCK_EMAIL && senha === MOCK_PASSWORD) {
      return res.status(200).json({ ok: true, user: { email: MOCK_EMAIL } });
    }

    return res.status(401).json({ ok: false, message: 'E-mail e/ou senha inválidos' });
  } catch (err) {
    return res.status(500).json({ ok: false, message: 'Erro interno' });
  }
}

