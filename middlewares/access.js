// Staff sessions are rows in staff_sessions, so they survive restarts, are shared by every
// app instance, and are gone for good once deleted (disable, logout, password change).
export function requireSession({ find, cookie }) {
  return async (req,res,next) => {
    const key = cookie(req);
    const user = key && await find(key);
    if (!user || user.disabled || user.role === 'consumer' || (user.temporary && user.expires <= new Date().toISOString())) return res.status(401).json({error:'Sign in to continue.'});
    req.user = user;
    next();
  };
}

export function requirePermanentPassword(req,res,next) {
  if (req.user.temporary) return res.status(403).json({error:'Change your temporary password first.'});
  next();
}
export function requireAdmin(req,res,next) {
  if (req.user.role !== 'admin') return res.status(403).json({error:'Superadmin access required.'});
  next();
}
