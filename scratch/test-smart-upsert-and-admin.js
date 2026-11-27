// test-smart-upsert-and-admin.js
const fs = require('fs');
const path = require('path');

// Mock localStorage and window
const store = {};
global.localStorage = {
  getItem: (k) => store[k] || null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};

global.window = {
  EduDB: null,
  App: { showToast: () => {} }
};

// Load js/db.js
const dbCode = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
eval(dbCode);

const db = global.window.EduDB;
console.log('--- 1. Testing Initial State ---');
console.log('Total users:', db.getUsers().length);
const admins = db.getUsers().filter(u => u.role === 'admin');
console.log('Admin count:', admins.length);
if (admins.length !== 1) throw new Error('Expected exactly 1 admin user, got ' + admins.length);

console.log('--- 2. Testing Adding Teacher (Guru Mapel) ---');
const teacher1 = db.addUser({
  username: '199504062023211013',
  password_hash: '123456',
  nama_lengkap: 'Syarif Hidayatullah S.Pd.',
  role: 'guru',
  kelas: '-',
  mapel: 'FISIKA',
  mata_pelajaran_list: ['FISIKA'],
  status_aktif: true
});
console.log('Added teacher 1:', teacher1.nama_lengkap, '| Mapel:', teacher1.mapel);

console.log('--- 3. Testing Smart Upsert (Re-saving Teacher with same NIP) ---');
let upsertSuccess = false;
try {
  const teacherUpdated = db.addUser({
    username: '199504062023211013',
    password_hash: 'newpassword123',
    nama_lengkap: 'Syarif Hidayatullah S.Pd.',
    role: 'guru',
    kelas: '-',
    mapel: 'FISIKA LANJUTAN',
    mata_pelajaran_list: ['FISIKA', 'FISIKA LANJUTAN'],
    status_aktif: true
  });
  console.log('Smart Upsert successful!');
  console.log('Updated teacher:', teacherUpdated.nama_lengkap, '| Updated mapel:', teacherUpdated.mapel, '| List:', teacherUpdated.mata_pelajaran_list);
  if (teacherUpdated.mapel !== 'FISIKA LANJUTAN') throw new Error('Teacher mapel not updated');
  upsertSuccess = true;
} catch (err) {
  console.error('Smart Upsert FAILED with error:', err.message);
  process.exit(1);
}

const allTeachers = db.getUsers('guru');
console.log('Total guru in DB:', allTeachers.length);
if (allTeachers.length !== 1) throw new Error('Expected exactly 1 guru after upsert, got ' + allTeachers.length);

console.log('--- 4. Testing Admin Deduplication in init() ---');
// Simulate duplicated admin in localStorage
const currentData = JSON.parse(store[db.DB_KEY] || '{}');
currentData.users.push({
  user_id: '718422a4-0b75-4938-847c-7936c39a4942',
  username: 'admin',
  email: 'sman4soppeng@gmail.com',
  nama_lengkap: 'Administrator SMAN 4 Soppeng',
  role: 'admin',
  kelas: '[object Object], [object Object]'
});
store[db.DB_KEY] = JSON.stringify(currentData);

// Re-init db to trigger deduplication
db.init();
const adminsAfterInit = db.getUsers().filter(u => u.role === 'admin');
console.log('Admin count after init deduplication:', adminsAfterInit.length);
console.log('Admin kelas:', adminsAfterInit[0].kelas);
if (adminsAfterInit.length !== 1) throw new Error('Admin deduplication failed! Count: ' + adminsAfterInit.length);
if (adminsAfterInit[0].kelas.includes('[object')) throw new Error('Admin kelas contains [object Object]!');

console.log('--- 5. Testing syncFromSupabase Mapping Simulation ---');
const mockRemoteUsers = [
  {
    user_id: '718422a4-0b75-4938-847c-7936c39a4942',
    username: null,
    email: 'sman4soppeng@gmail.com',
    role: 'admin',
    nama_lengkap: 'Administrator SMAN 4 Soppeng',
    assigned_kelas_json: [{ class_id: 'c1', nama_kelas: 'XII MIPA 1' }, { class_id: 'c2', nama_kelas: 'XII MIPA 2' }]
  },
  {
    user_id: '998422a4-0b75-4938-847c-7936c39a9999',
    username: '199504062023211013',
    email: 'syarif@sman4soppeng.sch.id',
    role: 'guru',
    nama_lengkap: 'Syarif Hidayatullah S.Pd.',
    assigned_mapel_json: ['FISIKA'],
    assigned_kelas_json: ['XII MIPA 1', 'XII MIPA 2']
  }
];

// Mock Supabase on db
db.supabase = {
  from: () => ({
    select: () => Promise.resolve({ data: mockRemoteUsers, error: null }),
    upsert: () => Promise.resolve({ error: null })
  })
};

db.syncFromSupabase().then(() => {
  const users = db.getUsers();
  console.log('Total users after sync:', users.length);
  const syncedAdmins = users.filter(u => u.role === 'admin');
  console.log('Admin count after sync:', syncedAdmins.length);
  console.log('Admin subtitle/kelas:', syncedAdmins[0].kelas);
  const syncedGuru = users.filter(u => u.role === 'guru');
  console.log('Guru count after sync:', syncedGuru.length);
  console.log('Guru kelas:', syncedGuru[0].kelas);
  console.log('Guru mapel:', syncedGuru[0].mapel);

  if (syncedAdmins.length !== 1) throw new Error('Admin duplicated in sync! Count: ' + syncedAdmins.length);
  if (syncedAdmins[0].kelas.includes('[object')) throw new Error('Admin kelas has [object Object]!');
  if (syncedGuru.length !== 1) throw new Error('Guru duplicated in sync!');
  if (syncedGuru[0].kelas !== 'XII MIPA 1, XII MIPA 2') throw new Error('Guru kelas wrong: ' + syncedGuru[0].kelas);

  console.log('\n✅ ALL TESTS PASSED SUCCESSFULLY! Smart Upsert & Admin Deduplication verified.');
}).catch(err => {
  console.error('Sync test failed:', err);
  process.exit(1);
});
