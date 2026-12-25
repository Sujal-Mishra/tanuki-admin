export const canonicalEmail=value=>typeof value==='string'&&value.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())
  ? value.trim().toLowerCase():null;

export function createStaffStore(pool){
  const query=async(sql,params)=>(await pool.query(sql,params)).rows;
  return {
    async brokerReady(){
      const r=(await query(`SELECT
        has_function_privilege(current_user,'tanuki_staff.start_admin_flow(uuid,text,text,uuid,text)','EXECUTE') AS can_start,
        has_function_privilege(current_user,'tanuki_staff.consume_admin_flow(uuid,text,text)','EXECUTE') AS can_consume,
        has_function_privilege(current_user,'tanuki_staff.open_admin_session(text,uuid,text,bigint,text)','EXECUTE') AS can_open,
        has_function_privilege(current_user,'tanuki_staff.current_admin_session(text,uuid,text,bigint)','EXECUTE') AS can_current,
        has_function_privilege(current_user,'tanuki_staff.revoke_admin_session(text)','EXECUTE') AS can_revoke`,[]))[0];
      return Object.values(r??{}).length===5&&Object.values(r).every(v=>v===true);
    },
    consumeAdminStart:async(client)=>(await query('SELECT tanuki_staff.consume_admin_start($1::text) AS ok',[client]))[0]?.ok===true,
    startAdminFlow:async(id,digest,client,previous=null,previousDigest=null)=>(await query(
      'SELECT tanuki_staff.start_admin_flow($1::uuid,$2::text,$3::text,$4::uuid,$5::text) AS ok',
      [id,digest,client,previous,previousDigest]))[0]?.ok===true,
    openAdminSession:async(session,id,subject,generation,previous=null)=>(await query(
      'SELECT tanuki_staff.open_admin_session($1::text,$2::uuid,$3::text,$4::bigint,$5::text) AS ok',
      [session,id,subject,generation,previous]))[0]?.ok===true,
    currentAdminSession:async(session,id,subject,generation)=>(await query(
      'SELECT * FROM tanuki_staff.current_admin_session($1::text,$2::uuid,$3::text,$4::bigint)',
      [session,id,subject,generation]))[0]??null,
    revokeAdminSession:async(session)=>(await query(
      'SELECT tanuki_staff.revoke_admin_session($1::text) AS ok',[session]))[0]?.ok===true,
    consumeAdminFlow:async(id,digest,ticket)=>(await query('SELECT * FROM tanuki_staff.consume_admin_flow($1::uuid,$2::text,$3::text)',[id,digest,ticket]))[0]??null,
    login:async(email,digest)=>(await query('SELECT * FROM tanuki_staff.login($1,$2)',[email,digest]))[0]??null,
    current:async(digest)=>(await query('SELECT * FROM tanuki_staff.current_member($1)',[digest]))[0]??null,
    list:(actor)=>query('SELECT * FROM tanuki_staff.list_members($1,$2)',[actor.digest,actor.generation]),
    set:async(actor,email,active)=>(await query('SELECT * FROM tanuki_staff.set_admin($1,$2,$3,$4)',
      [actor.digest,actor.generation,email,active]))[0]??null,
  };
}
