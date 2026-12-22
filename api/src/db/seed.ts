import { loadConfig } from '../config.js';
import { hashPassword } from '../lib/password.js';
import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';

/**
 * Creates demo users and a few tickets for LOCAL DEMOS ONLY.
 * The passwords below are public (they are in the README) and must never be
 * used on a real deployment. In production mode the script refuses to run
 * unless ALLOW_DEMO_SEED=true is set explicitly (for the Docker demo).
 */
const DEMO_USERS = [
  { email: 'admin@helpdesk.local', fullName: 'Ayşe Admin', role: 'admin', password: 'Demo-Admin-2026!' },
  { email: 'tech@helpdesk.local', fullName: 'Mehmet Teknisyen', role: 'technician', password: 'Demo-Tech-2026!' },
  { email: 'user@helpdesk.local', fullName: 'Zeynep Kullanıcı', role: 'user', password: 'Demo-User-2026!' },
] as const;

const config = loadConfig();
if (config.nodeEnv === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
  console.error('Refusing to seed demo users in production (set ALLOW_DEMO_SEED=true for a local demo).');
  process.exit(1);
}

const db = createPool(config.databaseUrl);
try {
  await runMigrations(db);
  const ids: Record<string, number> = {};
  for (const u of DEMO_USERS) {
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [u.email, u.fullName, await hashPassword(u.password), u.role],
    );
    ids[u.role] = rows[0]!.id;
  }

  const { rows } = await db.query<{ n: string }>('SELECT COUNT(*) AS n FROM tickets');
  if (Number(rows[0]?.n) === 0) {
    const samples = [
      ['VPN bağlantısı kopuyor', 'Evden çalışırken VPN her 10 dakikada bir düşüyor.', 'network', 'high'],
      ['Yazıcı çıktı vermiyor', '2. kattaki yazıcı kuyrukta bekleyen işleri basmıyor.', 'hardware', 'medium'],
      ['Outlook şifre sıfırlama', 'Şifremi unuttum, e-postama giremiyorum.', 'account', 'critical'],
    ] as const;
    for (const [title, description, category, priority] of samples) {
      const created = await db.query<{ id: number }>(
        `INSERT INTO tickets (title, description, category, priority, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [title, description, category, priority, ids.user],
      );
      await db.query(
        `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, details)
         VALUES ($1, 'ticket.created', 'ticket', $2, $3)`,
        [ids.user, created.rows[0]!.id, JSON.stringify({ status: 'open', priority, source: 'seed' })],
      );
    }
  }
  console.log('Seeded demo users (local demo only):');
  for (const u of DEMO_USERS) console.log(`  ${u.role.padEnd(10)} ${u.email}`);
} finally {
  await db.end();
}
