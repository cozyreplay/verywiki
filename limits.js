// Limits on how often something can be tried. Counts are kept in memory, so
// restarting the server clears them. Only used by Advanced wikis.

function createLimit(max, minutes) {
  const windowMs = minutes * 60 * 1000;
  const attempts = new Map(); // key -> times of recent attempts

  function recent(key) {
    return (attempts.get(key) || []).filter(time => time > Date.now() - windowMs);
  }

  return {
    // Counts one attempt. Returns 0 if it is allowed, or else the minutes to wait.
    take(key) {
      // Forget old keys now and then, so the list cannot grow for ever
      if (attempts.size > 5000) {
        for (const old of attempts.keys()) if (!recent(old).length) attempts.delete(old);
      }
      const times = recent(key);
      if (times.length >= max) return Math.ceil((times[0] + windowMs - Date.now()) / 60000);
      attempts.set(key, [...times, Date.now()]);
      return 0;
    },
    // Takes back the latest attempt, for one that should not count
    forgive(key) {
      attempts.set(key, recent(key).slice(0, -1));
    },
    clear(key) {
      attempts.delete(key);
    }
  };
}

// The visitor's address. A proxy on this computer, such as one providing HTTPS,
// adds the real address to the end of X-Forwarded-For. The header is ignored on
// direct connections from elsewhere, which could put anything in it.
function clientAddress(req) {
  const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded && (address === '::1' || address.startsWith('127.'))) return forwarded.split(',').pop().trim();
  return address;
}

function tooMany(res, minutes) {
  res.status(429).json({ error: `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.` });
}

module.exports = {
  // Wrong passwords for one name from one address, and from one address overall
  passwordByName: createLimit(5, 15),
  passwordByAddress: createLimit(30, 15),
  signup: createLimit(5, 60),
  publish: createLimit(10, 10),
  edit: createLimit(30, 10),
  clientAddress,
  tooMany
};
