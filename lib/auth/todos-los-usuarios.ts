import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Todas las cuentas de Supabase Auth, página a página.
 *
 * POR QUÉ (10 dic 2026). listUsers devuelve como mucho 1.000 cuentas por
 * llamada, y ya hay 1.157. Las más antiguas quedan en la segunda página. El
 * centinela buscaba ahí su cuenta de comprobación, no la encontraba, intentaba
 * crearla otra vez («already been registered») y se saltaba todo el recorrido
 * de usuario. Los correos de retención y las bienvenidas atrasadas también se
 * dejaban fuera a esas cuentas sin avisar.
 */
export async function todosLosUsuarios(admin: SupabaseClient): Promise<User[]> {
  const todos: User[] = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("listUsers: " + error.message);
    todos.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return todos;
}
