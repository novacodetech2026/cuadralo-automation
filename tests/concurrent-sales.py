import subprocess, concurrent.futures, threading
from decimal import Decimal
DB='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
def sql(q):
 return subprocess.run(['psql',DB,'-X','-At','-v','ON_ERROR_STOP=1','-c',q],capture_output=True,text=True)
def check(q):
 r=sql(q)
 if r.returncode: raise RuntimeError(r.stderr)
 return r.stdout.strip()
u='a0000000-0000-4000-8000-000000000099'
b='b0000000-0000-4000-8000-000000000099'
p='c0000000-0000-4000-8000-000000000099'
check(f"insert into auth.users(id,email,email_confirmed_at,created_at) values ('{u}','concurrency@example.invalid',now(),now()); insert into public.businesses(id,name,created_by) values ('{b}','Concurrency','{u}'); insert into public.business_members(business_id,user_id,role) values ('{b}','{u}','owner') on conflict do nothing; insert into public.products(id,business_id,name,price,stock) values ('{p}','{b}','P0',1,1)")
barrier=threading.Barrier(2)
def sale(key):
 barrier.wait()
 return sql(f"""begin; set local role authenticated; select set_config('request.jwt.claim.sub','{u}',true); select public.complete_manual_sale('{b}','Efectivo','[{{"productId":"{p}","quantity":1}}]'::jsonb,0,null,'{key}'); select pg_sleep(2); commit;""")
with concurrent.futures.ThreadPoolExecutor(2) as pool:
 results=list(pool.map(sale,['race-a','race-b']))
assert sum(r.returncode==0 for r in results)==1, [(r.stdout,r.stderr) for r in results]
loser = next(r for r in results if r.returncode != 0)
assert 'ERROR:  OUT_OF_STOCK:P0' in loser.stderr or 'ERROR:  INSUFFICIENT_STOCK:P0:' in loser.stderr, [(r.returncode,r.stdout,r.stderr) for r in results]
assert Decimal(check(f"select stock from public.products where id='{p}'"))==Decimal('0')
assert check(f"select count(*) from public.sales where business_id='{b}'")=='1'
print('PASS: simultaneous competing sales, no oversell')
