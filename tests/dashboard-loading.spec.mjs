import { test, expect } from '@playwright/test';
const uid='11111111-1111-4111-8111-111111111111', bid='22222222-2222-4222-8222-222222222222';
async function dashboard(page, fail, role='owner') {
 const user={id:uid,email:'qa@example.invalid',app_metadata:{},user_metadata:{display_name:'QA'},aud:'authenticated'};
 const token=['e30',Buffer.from(JSON.stringify({sub:uid,role:'authenticated',exp:4102444800})).toString('base64url'),'test'].join('.');
 await page.addInitScript(({user,token})=>localStorage.setItem('sb-xtumewhjfajrwgadzysi-auth-token',JSON.stringify({access_token:token,refresh_token:'test',expires_at:4102444800,expires_in:3600,token_type:'bearer',user})),{user,token});
 await page.route('https://xtumewhjfajrwgadzysi.supabase.co/**', async route=>{
  const path=new URL(route.request().url()).pathname;
  let body=[];
  if(fail && path.endsWith('/'+fail)) return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({code:'PGRST202',message:'Could not find the function in schema cache'})});
  if(path.includes('/auth/')) body=user;
  else if(path.endsWith('/business_members'))body=[{id:uid,business_id:bid,user_id:uid,role,created_at:new Date().toISOString()}];
  else if(path.endsWith('/profiles'))body={id:uid,display_name:'QA',language:'es',onboarding_completed:true,onboarding_step:5,onboarding_data:{},first_steps_dismissed:true};
  else if(path.endsWith('/businesses'))body={id:bid,name:'QA Dashboard',currency:'DOP',timezone:'America/New_York',language:'es',created_by:uid,created_at:new Date().toISOString()};
  else if(path.endsWith('/get_unread_notifications_count'))body=0;
  else if(path.endsWith('/get_notification_preferences'))body={businessId:bid,role};
  else if(path.endsWith('/accept_pending_invitations'))body=0;
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('http://127.0.0.1:3000/');
}
test('dashboard loads with successful empty data',async({page})=>{
 await dashboard(page);
 await expect(page.getByText('QA Dashboard').first()).toBeVisible();
 await expect(page.locator('main section[aria-label="Reportes"]')).toBeVisible();
 await expect(page.getByRole('alert')).toHaveCount(0);
});
test('notification RPC failure does not prevent dashboard metrics',async({page})=>{
 await dashboard(page,'get_user_notifications');
 await expect(page.locator('main section[aria-label="Reportes"]')).toBeVisible();
 await expect(page.getByRole('alert')).toHaveCount(0);
});
for(const failing of ['get_sales_with_details','expenses','get_business_products'])test(`${failing} failure shows retry and never zero metrics`,async({page})=>{
 await dashboard(page,failing);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.locator('main section[aria-label="Reportes"]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/reintentar/i})).toBeVisible();
});
test('employee dashboard never requests financial repositories',async({page})=>{
 const reads=[]; page.on('request',r=>reads.push(new URL(r.url()).pathname));
 await dashboard(page,null,'employee');
 await expect(page.getByText('QA Dashboard').first()).toBeVisible();
 expect(reads.some(p=>p.endsWith('/expenses')||p.endsWith('/get_sales_with_details'))).toBe(false);
 await expect(page.locator('main section[aria-label="Reportes"]')).toHaveCount(0);
});
