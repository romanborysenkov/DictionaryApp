export type Me = {
  id: string;
  email: string;
  display_name: string;
  has_password: boolean;
  created_at: string;
  google: { linked: boolean; email: string | null };
};

export type AuthConfig = { signup_open: boolean; google_client_id: string | null };
