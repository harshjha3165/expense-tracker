// Paste your Supabase project details here (Supabase dashboard > Project Settings > API).
// The anon key is meant to be public: the database rules in schema.sql keep each
// person's expenses private. Never put the service_role key here.
// While these are empty the app runs in demo mode and saves only on this device.
//
// USERS are the only people who can log in. They type their id on the login screen.
// Create each one in the Supabase dashboard (Authentication > Users > Add user, with
// "Auto Confirm User" ticked) using the same email as below and a password of their
// choice. The emails do not need to be real. Passwords live only in Supabase: never
// write them in this file, because this file is public.
window.APP_CONFIG = {
  USERS: [
    { id: "harsh", name: "Harsh", email: "harsh@example.com" },
    { id: "mahek", name: "Mahek", email: "mahek@example.com" },
  ],
  SUPABASE_URL: "https://loemntmjrjafwdfutjmd.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_PXogLPQR-VZdP7wxwQEVtA_rJIJTylf",
};
