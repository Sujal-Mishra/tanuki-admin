export const canonicalEmail=value=>typeof value==='string'&&value.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())
  ? value.trim().toLowerCase():null;

export function createStaffStore(pool){
  const query=async(sql,params)=>(await pool.query(sql,params)).rows;
  return {
    async brokerReady(){const r=(await query("SELECT has_function_privilege(current_user,'tanuki_staff.start_admin_flow(uuid,text)','EXECUTE') AS can_start,has_function_privilege(current_user,'tanuki_staff.consume_admin_flow(uuid,text,text)','EXECUTE') AS can_consume",[]))[0];return r?.can_start===true&&r?.can_consume===true;},
    startAdminFlow:async(id,digest)=>(await query('SELECT tanuki_staff.start_admin_flow($1::uuid,$2::text) AS ok',[id,digest]))[0]?.ok===true,
    consumeAdminFlow:async(id,digest,ticket)=>(await query('SELECT * FROM tanuki_staff.consume_admin_flow($1::uuid,$2::text,$3::text)',[id,digest,ticket]))[0]??null,
    login:async(email,digest)=>(await query('SELECT * FROM tanuki_staff.login($1,$2)',[email,digest]))[0]??null,
    current:async(digest)=>(await query('SELECT * FROM tanuki_staff.current_member($1)',[digest]))[0]??null,
    list:(actor)=>query('SELECT * FROM tanuki_staff.list_members($1,$2)',[actor.digest,actor.generation]),
    set:async(actor,email,active)=>(await query('SELECT * FROM tanuki_staff.set_admin($1,$2,$3,$4)',
      [actor.digest,actor.generation,email,active]))[0]??null,
  };
}
