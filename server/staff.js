export const canonicalEmail=value=>typeof value==='string'&&value.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())
  ? value.trim().toLowerCase():null;

export function createStaffStore(pool){
  const query=async(sql,params)=>(await pool.query(sql,params)).rows;
  return {
    login:async(email,digest)=>(await query('SELECT * FROM tanuki_staff.login($1,$2)',[email,digest]))[0]??null,
    current:async(digest)=>(await query('SELECT * FROM tanuki_staff.current_member($1)',[digest]))[0]??null,
    list:(actor)=>query('SELECT * FROM tanuki_staff.list_members($1,$2)',[actor.digest,actor.generation]),
    set:async(actor,email,active)=>(await query('SELECT * FROM tanuki_staff.set_admin($1,$2,$3,$4)',
      [actor.digest,actor.generation,email,active]))[0]??null,
  };
}
