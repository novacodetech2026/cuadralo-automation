import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';
test('checkout retry survives reload and clears after success', async ({page}) => {
 const source=readFileSync('src/screens/CheckoutScreen.tsx','utf8');
 const handler=source.slice(source.indexOf('  async function handleConfirmSale()'),source.indexOf('\n  return ('));
 const js=(await transform(handler,{loader:'ts'})).code;
 await page.route('https://checkout.test/**',r=>r.fulfill({contentType:'text/html',body:'<html></html>'}));
 await page.goto('https://checkout.test/');
 const run=async(ok)=>page.evaluate(async({js,ok})=>{
 const attempt={current:null}, currentBusiness={id:'test'}, paymentMethod='Efectivo', cart=[{productId:'p',quantity:1}],discountValue=0,discountType='fixed',isSubmittingSale=false,invalidDiscount=false;
 let key; const setErrorMessage=()=>{},t=x=>x,navigateTo=()=>{},completeSale=async(_,opts)=>{key=opts.idempotencyKey;return {ok}};
 await eval('(async()=>{'+js+';await handleConfirmSale()})()');return key;
 },{js,ok});
 const first=await run(false);expect(first).toMatch(/^pos:/);
 await page.reload();expect(await run(false)).toBe(first);
 expect(await run(true)).toBe(first);expect(await run(false)).not.toBe(first);
});
test('both idempotency errors localized in eight languages',async()=>{
 const s=readFileSync('src/services/supabaseErrors.ts','utf8');
 const block=s.match(/const messages: Record<string,string> = (\{[^\n]+\});/);
 expect(block).not.toBeNull();const m=JSON.parse(block[1]);
 expect(Object.keys(m).sort()).toEqual(['de','en','es','fr','ht','it','nl','pt']);
 expect(new Set(Object.values(m)).size).toBe(8);
 expect(s).toContain('LEGACY_IDEMPOTENCY_REVIEW_REQUIRED');expect(s).toContain('IDEMPOTENCY_CONFLICT');
});