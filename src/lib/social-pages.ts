// The API returns at most 1,000 rows, even when an account has multiple Drive folders.
export async function socialPages<T>(load:(start:number,end:number)=>PromiseLike<{data:T[]|null;error:unknown}>) {
  const rows:T[]=[];
  for(;;){
    const {data,error}=await load(rows.length,rows.length+999);
    if(error || !data)throw new Error("Queue unavailable");
    rows.push(...data);
    if(data.length<1000)return rows;
  }
}
