import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import {
  classifyAttachmentCategory,
  detectPendingShortcut,
  mergePendingEditableData,
  mergeTranscribedInstruction,
  parseExplicitSaleRequest,
  parsePendingActionQuickRevision,
  partitionAttachments,
  resolveSaleFromPaymentReply,
  sanitizeAssistantProse,
  stripRoboticVoiceMetaPhrases,
  validateAndHydrateProposal,
  type CatalogProduct,
} from '../supabase/functions/cuadralo-ai/nlu';
import {
  buildStructuredConversationMessages,
  createEmptyMemory,
  mergeConversationMemory,
  parseConversationMemory,
  resolveAnaphoricProductFromMemory,
  resolveContextualFollowUp,
} from '../supabase/functions/cuadralo-ai/memory';
import { detectMessageLanguage } from '../supabase/functions/cuadralo-ai/i18n';

const ROOT = resolve(import.meta.dir, '..');

const SAMPLE_CATALOG: CatalogProduct[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Martillo Pro',
    price: 450,
    cost_price: 280,
    stock: 20,
    min_stock: 5,
    unit: 'unidad',
    category: 'Ferretería',
    sku: 'FER-001',
    barcode: '7501001001001',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Destornillador Cruz',
    price: 180,
    cost_price: 90,
    stock: 3,
    min_stock: 5,
    unit: 'unidad',
    category: 'Ferretería',
    sku: 'FER-002',
    barcode: '7501001001002',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Taladro Inalámbrico',
    price: 3500,
    cost_price: 2200,
    stock: 0,
    min_stock: 2,
    unit: 'unidad',
    category: 'Herramientas Eléctricas',
    sku: 'HER-003',
    barcode: '7501001001003',
  },
];

describe('Cuadralo AI Conversational Flow — Unified Voice & Text Context', () => {
  it('1. Explicitly differentiates audio, image, and document attachments across formats', () => {
    expect(classifyAttachmentCategory('audio/webm;codecs=opus', 'nota-de-voz.webm')).toBe('audio');
    expect(classifyAttachmentCategory('audio/mp4', 'voice.m4a')).toBe('audio');
    expect(classifyAttachmentCategory('audio/ogg', 'clip.ogg')).toBe('audio');
    expect(classifyAttachmentCategory('application/octet-stream', 'grabacion.m4a')).toBe('audio');

    expect(classifyAttachmentCategory('image/jpeg', 'foto-producto.jpg')).toBe('image');
    expect(classifyAttachmentCategory('image/png', 'etiqueta.png')).toBe('image');
    expect(classifyAttachmentCategory('image/webp', 'captura.webp')).toBe('image');
    expect(classifyAttachmentCategory('', 'recibo.PNG')).toBe('image');

    expect(classifyAttachmentCategory('application/pdf', 'factura.pdf')).toBe('document');
    expect(classifyAttachmentCategory('text/csv', 'inventario.csv')).toBe('document');
    expect(
      classifyAttachmentCategory(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'catalogo.xlsx'
      )
    ).toBe('document');

    const partitioned = partitionAttachments([
      { name: 'nota-de-voz.webm', mime: 'audio/webm;codecs=opus' },
      { name: 'factura.jpg', mime: 'image/jpeg' },
      { name: 'catalogo.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { name: 'lista.pdf', mime: 'application/pdf' },
    ]);

    expect(partitioned.audio.map((a) => a.name)).toEqual(['nota-de-voz.webm']);
    expect(partitioned.images.map((a) => a.name)).toEqual(['factura.jpg']);
    expect(partitioned.documents.map((a) => a.name)).toEqual(['catalogo.xlsx', 'lista.pdf']);
  });

  it('2. Processes voice transcription identically to typed text without document placeholder injection', () => {
    const voiceOnlyInstruction = mergeTranscribedInstruction('', ['Solo el total'], false);
    expect(voiceOnlyInstruction).toBe('Solo el total');
    expect(voiceOnlyInstruction).not.toContain('Analyze the attached file');

    // Historical voice-only turns that previously had legacy placeholder text are filtered out cleanly
    const memory = mergeConversationMemory(createEmptyMemory(), {
      lastQueryTopic: 'inventory_summary',
      lastAssistantQuestion: '¿Quieres solo el total o también la lista?',
      preferredLanguage: 'es',
    });

    const structured = buildStructuredConversationMessages({
      systemPrompt: 'SYSTEM',
      contextSnapshot: { inputMode: 'voice' },
      memory,
      history: [
        { role: 'user', content: '¿Cuántos productos tengo en inventario?' },
        { role: 'assistant', content: '¿Quieres solo el total o también la lista?' },
        {
          role: 'user',
          content: 'Analyze the attached file and summarize its relevant business data.',
          isAudioOnly: true,
        },
      ],
      currentUserMessage: voiceOnlyInstruction,
    });

    expect(structured[0].role).toBe('system');
    expect(structured[1].content).toContain('LIVE_CONTEXT_AND_MEMORY');
    expect(structured[1].content).toContain('lastQueryTopic');
    expect(structured[1].content).toContain('lastAssistantQuestion');
    // Legacy document placeholder from old audio turn was skipped
    expect(structured.some((m) => m.content.includes('Analyze the attached file'))).toBe(false);
    // Current voice transcription is the final user message, identical to typed text
    expect(structured[structured.length - 1]).toEqual({
      role: 'user',
      content: 'Solo el total',
    });
  });

  it('3. Preserves exact product list order (fixing reversed ordinal selection) across 8 languages', () => {
    const memory = mergeConversationMemory(createEmptyMemory(), {
      addProducts: SAMPLE_CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku ?? null,
        barcode: p.barcode ?? null,
      })),
      lastListedProducts: SAMPLE_CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku ?? null,
        barcode: p.barcode ?? null,
      })),
      preferredLanguage: 'es',
    });

    // Order must be preserved (index 0 = Martillo Pro, index 1 = Destornillador Cruz, index 2 = Taladro)
    expect(memory.recentProducts.map((p) => p.name)).toEqual([
      'Martillo Pro',
      'Destornillador Cruz',
      'Taladro Inalámbrico',
    ]);
    expect(memory.lastListedProducts.map((p) => p.name)).toEqual([
      'Martillo Pro',
      'Destornillador Cruz',
      'Taladro Inalámbrico',
    ]);

    // First item across languages
    for (const phrase of [
      'el primero',
      'la primera',
      'the first one',
      'o primeiro',
      'le premier',
      'il primo',
      'das erste',
      'de eerste',
      'premye a',
    ]) {
      const ref = resolveAnaphoricProductFromMemory(phrase, memory);
      expect(ref?.id).toBe(SAMPLE_CATALOG[0].id);
    }

    // Second & third items
    expect(resolveAnaphoricProductFromMemory('el segundo', memory)?.id).toBe(SAMPLE_CATALOG[1].id);
    expect(resolveAnaphoricProductFromMemory('the second one', memory)?.id).toBe(
      SAMPLE_CATALOG[1].id
    );
    expect(resolveAnaphoricProductFromMemory('el tercero', memory)?.id).toBe(SAMPLE_CATALOG[2].id);
    expect(resolveAnaphoricProductFromMemory('the third one', memory)?.id).toBe(
      SAMPLE_CATALOG[2].id
    );

    // Anaphora "ese producto" resolves active product
    const withActive = mergeConversationMemory(memory, {
      activeProduct: {
        id: SAMPLE_CATALOG[1].id,
        name: SAMPLE_CATALOG[1].name,
        lastSeenAt: '2026-12-12T10:05:00Z',
      },
    });
    expect(resolveAnaphoricProductFromMemory('¿Cuánto cuesta ese producto?', withActive)?.id).toBe(
      SAMPLE_CATALOG[1].id
    );
    expect(resolveAnaphoricProductFromMemory('Edit that product', withActive)?.id).toBe(
      SAMPLE_CATALOG[1].id
    );

    // Persistence round-trip keeps version 2 fields
    const reparsed = parseConversationMemory(JSON.parse(JSON.stringify(withActive)));
    expect(reparsed.lastListedProducts).toHaveLength(3);
    expect(reparsed.lastListedProducts[0].name).toBe('Martillo Pro');
  });

  it('4. Resolves contextual follow-ups: "solo el total", "el primero", "sí", "no", "los agotados"', () => {
    const invMemory = mergeConversationMemory(createEmptyMemory(), {
      lastQueryTopic: 'inventory_summary',
      lastListedProducts: SAMPLE_CATALOG.map((p) => ({ id: p.id, name: p.name })),
      lastAssistantQuestion: '¿Quieres solo el total o ver la lista?',
      preferredLanguage: 'es',
    });

    // "solo el total" in Spanish, English, Portuguese, French, Italian, German, Dutch, Haitian Creole
    for (const phrase of [
      'Solo el total',
      'Just the total',
      'Só o total',
      'Juste le total',
      'Solo il totale',
      'Nur die Summe',
      'Alleen het totaal',
      'Sèlman total la',
    ]) {
      const resolved = resolveContextualFollowUp(phrase, invMemory, {
        hasActivePending: false,
        lastAssistantContent: '¿Quieres solo el total o ver la lista?',
        lastUserContent: '¿Cuántos productos tengo en inventario?',
      });
      expect(resolved?.kind).toBe('inventory_total_only');
      if (resolved?.kind === 'inventory_total_only') {
        expect(resolved.recommendedTool).toBe('get_inventory_summary');
      }
    }

    // "solo el total" after a metrics query resolves to metrics_total_only
    const metricsMemory = mergeConversationMemory(createEmptyMemory(), {
      lastQueryTopic: 'business_metrics',
      preferredLanguage: 'es',
    });
    const metricsTotal = resolveContextualFollowUp('solo el total', metricsMemory, {
      hasActivePending: false,
      lastAssistantContent: '¿Quieres el resumen de ventas de hoy?',
    });
    expect(metricsTotal?.kind).toBe('metrics_total_only');
    if (metricsTotal?.kind === 'metrics_total_only') {
      expect(metricsTotal.recommendedTool).toBe('get_business_metrics');
    }

    // "el primero" resolves to ordinal_selection with live product reference
    const ordinal = resolveContextualFollowUp('el primero', invMemory, {
      hasActivePending: false,
    });
    expect(ordinal?.kind).toBe('ordinal_selection');
    if (ordinal?.kind === 'ordinal_selection') {
      expect(ordinal.index).toBe(0);
      expect(ordinal.product.id).toBe(SAMPLE_CATALOG[0].id);
    }

    // "los agotados" & "los de stock bajo" map to exact PostgreSQL stockFilter values
    const outOfStock = resolveContextualFollowUp('los agotados', invMemory, {
      hasActivePending: false,
    });
    expect(outOfStock?.kind).toBe('inventory_list_all');
    if (outOfStock?.kind === 'inventory_list_all') {
      expect(outOfStock.recommendedTool).toBe('list_products');
      expect(outOfStock.stockFilter).toBe('out_of_stock');
    }

    const lowStock = resolveContextualFollowUp('los de stock bajo', invMemory, {
      hasActivePending: false,
    });
    expect(lowStock?.kind).toBe('inventory_list_all');
    if (lowStock?.kind === 'inventory_list_all') {
      expect(lowStock.stockFilter).toBe('low_stock');
    }

    // "sí" / "no" answering a read-only question (when NO pending card is open)
    const yesToQuestion = resolveContextualFollowUp('Sí', invMemory, {
      hasActivePending: false,
      lastAssistantContent: '¿Quieres ver los productos agotados?',
    });
    expect(yesToQuestion?.kind).toBe('affirmative_followup');
    if (yesToQuestion?.kind === 'affirmative_followup') {
      expect(yesToQuestion.answersQuestion).toContain('?');
    }

    const noToQuestion = resolveContextualFollowUp('No, gracias', invMemory, {
      hasActivePending: false,
      lastAssistantContent: '¿Quieres ver la lista completa?',
    });
    expect(noToQuestion?.kind).toBe('negative_followup');

    // When a pending action card IS open, "sí" / "no" are handled by pending shortcuts, NOT read-only follow-up
    expect(
      resolveContextualFollowUp('Sí', invMemory, {
        hasActivePending: true,
        lastAssistantContent: 'Confirma esta venta',
      })
    ).toBeNull();
  });

  it('5. Handles "mejor siete" on active pending sale cards (preserving unitPrice / FIX 01) AND on pendingSaleDraft', () => {
    // 5a. Spoken-number guard: "sí, siete" or "mejor siete" NEVER prematurely confirms old quantity
    expect(detectPendingShortcut('Sí, siete')).toBe('none');
    expect(detectPendingShortcut('Mejor siete')).toBe('none');
    expect(detectPendingShortcut('Que sean siete')).toBe('none');
    expect(detectPendingShortcut('Make it seven')).toBe('none');
    // Normal confirmations (including Spanish "de acuerdo" with preposition "de") STILL confirm
    expect(detectPendingShortcut('Sí')).toBe('confirm');
    expect(detectPendingShortcut('De acuerdo')).toBe('confirm');
    expect(detectPendingShortcut('No, cancela')).toBe('cancel');

    // 5b. Quick revision parser resolves "mejor siete" -> { quantity: 7 } across languages
    expect(parsePendingActionQuickRevision('Mejor siete', 'sale')).toEqual({ quantity: 7 });
    expect(parsePendingActionQuickRevision('Que sean 7', 'sale')).toEqual({ quantity: 7 });
    expect(parsePendingActionQuickRevision('Make it seven', 'sale')).toEqual({ quantity: 7 });
    expect(parsePendingActionQuickRevision('Mejor siete en tarjeta', 'sale')).toEqual({
      paymentMethod: 'Tarjeta',
      quantity: 7,
    });
    expect(parsePendingActionQuickRevision('Mejor por transferencia', 'sale')).toEqual({
      paymentMethod: 'Transferencia',
    });
    expect(parsePendingActionQuickRevision('Mejor a 400', 'sale')).toEqual({ unitPrice: 400 });
    expect(parsePendingActionQuickRevision('Mejor siete', 'stock')).toEqual({ quantity: 7 });
    expect(parsePendingActionQuickRevision('Mejor a 500', 'edit_product')).toEqual({ price: 500 });

    // 5c. Applying { quantity: 7 } through mergePendingEditableData preserves unitPrice = 450 (FIX 01 intact!)
    const initialSale = validateAndHydrateProposal({
      kind: 'sale',
      rawPayload: {
        payment_method: 'Efectivo',
        items: [{ productId: SAMPLE_CATALOG[0].id, quantity: 5 }],
      },
      products: SAMPLE_CATALOG,
      today: '2026-12-12',
      language: 'es',
      isFinancialManager: true,
      callerRole: 'owner',
      currency: 'DOP',
      requireExplicitPayment: true,
    });
    expect(initialSale.ok).toBe(true);
    if (!initialSale.ok) throw new Error('expected valid sale');

    const revised = mergePendingEditableData(
      initialSale.editableData,
      parsePendingActionQuickRevision('Mejor siete', 'sale')!,
      SAMPLE_CATALOG,
      '2026-12-12',
      'es',
      true,
      'owner',
      'DOP'
    );
    expect(revised.ok).toBe(true);
    if (!revised.ok || revised.editableData.kind !== 'sale') throw new Error('expected revised sale');
    expect(revised.editableData.items[0].quantity).toBe(7);
    expect(revised.editableData.items[0].unitPrice).toBe(450);
    expect(revised.editableData.items[0].quantity * revised.editableData.items[0].unitPrice).toBe(3150);

    // 5d. Voice sale regression: "Vendí cinco martillos" -> payment prompt -> voice "Mejor siete en efectivo"
    const step1 = parseExplicitSaleRequest('Vendí cinco martillos', SAMPLE_CATALOG, 'es');
    expect(step1?.matched).toBe(true);
    expect(step1?.quantity).toBe(5);
    expect(step1?.paymentMethod).toBeNull();
    expect(step1?.paymentPrompt).toBeTruthy();

    const step2 = resolveSaleFromPaymentReply(
      [
        { role: 'user', content: 'Vendí cinco martillos' },
        {
          role: 'assistant',
          content: step1!.paymentPrompt!,
          metadata: {
            pendingSaleDraft: [
              {
                productId: SAMPLE_CATALOG[0].id,
                productName: SAMPLE_CATALOG[0].name,
                quantity: 5,
              },
            ],
          },
        },
      ],
      'Mejor siete, en efectivo',
      SAMPLE_CATALOG
    );
    expect(step2).toEqual({
      items: [{ productId: SAMPLE_CATALOG[0].id, quantity: 7 }],
      paymentMethod: 'Efectivo',
    });

    // Complete single-turn voice sale still works
    const singleTurn = parseExplicitSaleRequest(
      'Vendí siete martillos en efectivo',
      SAMPLE_CATALOG,
      'es'
    );
    expect(singleTurn?.matched).toBe(true);
    expect(singleTurn?.quantity).toBe(7);
    expect(singleTurn?.paymentMethod).toBe('Efectivo');
  });

  it('6. Supports clean intent switching without hijacking new queries or actions', () => {
    // Even if a pending sale card is open, switching to an inventory question or new write returns null
    const newIntents = [
      '¿Cuántos productos tengo en inventario?',
      'Muéstrame los productos agotados',
      'Crea un producto llamado Llave Inglesa a 300',
      'Busca taladro',
      'Registra un gasto de 500 de luz',
      'How many products do I have in inventory?',
      'List out of stock products',
      'Solo el total',
    ];
    for (const msg of newIntents) {
      expect(detectPendingShortcut(msg)).toBe('none');
      expect(parsePendingActionQuickRevision(msg, 'sale')).toBeNull();
    }
  });

  it('7. Strips robotic voice meta-phrases across languages while preserving natural prose', () => {
    expect(
      stripRoboticVoiceMetaPhrases(
        'He leído la transcripción: tienes 12 productos registrados y 145 unidades disponibles.'
      )
    ).toBe('Tienes 12 productos registrados y 145 unidades disponibles.');

    expect(
      stripRoboticVoiceMetaPhrases(
        'Según tu nota de voz, actualicé la cantidad a 7 unidades.'
      )
    ).toBe('Actualicé la cantidad a 7 unidades.');

    expect(
      sanitizeAssistantProse(
        'I have read the transcription: you have 12 registered products and 145 total units.'
      )
    ).toBe('You have 12 registered products and 145 total units.');

    expect(
      sanitizeAssistantProse("J'ai écouté votre note vocale : vous avez 12 produits enregistrés.")
    ).toBe('Vous avez 12 produits enregistrés.');

    // Normal prose is completely untouched
    expect(
      sanitizeAssistantProse('Tienes 12 productos registrados (145 unidades en total).')
    ).toBe('Tienes 12 productos registrados (145 unidades en total).');

    // Spoken language detection stays accurate across 8 languages
    expect(detectMessageLanguage('Solo el total de productos', 'en')).toBe('es');
    expect(detectMessageLanguage('Just the total products please', 'es')).toBe('en');
    expect(detectMessageLanguage('Combien de produits ai-je en stock', 'es')).toBe('fr');
  });

  it('8. Edge function contract: real tools, stock_filter normalization, zero file requests for DB data', () => {
    const indexSrc = readFileSync(
      resolve(ROOT, 'supabase/functions/cuadralo-ai/index.ts'),
      'utf8'
    );
    expect(indexSrc).toContain("name: 'get_inventory_summary'");
    expect(indexSrc).toContain("db.rpc('ai_inventory_summary'");
    expect(indexSrc).toContain('function normalizeStockFilterArg');
    expect(indexSrc).toContain("if (value === 'low' || value === 'low_stock') return 'low_stock'");
    expect(indexSrc).toContain("if (value === 'out' || value === 'out_of_stock') return 'out_of_stock'");
    expect(indexSrc).toContain('partitionAttachments(');
    expect(indexSrc).toContain('resolveContextualFollowUp(');
    expect(indexSrc).toContain('parsePendingActionQuickRevision(');
    expect(indexSrc).toContain('NEVER ask the user to upload a file');
    expect(indexSrc).toContain('NEVER ask for confirmation on read-only queries');
    expect(indexSrc).toContain('He leído la transcripción');
    expect(indexSrc).toContain('nonAudioAttachments.length > 0 || text.length > 140 ? 10 : 6');
  });
});

describe('PostgreSQL (PGlite) — public.ai_inventory_summary RPC security, accuracy & RBAC', () => {
  async function setupInventorySummaryDb() {
    const pg = new PGlite();
    await pg.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE SCHEMA IF NOT EXISTS private;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      END $$;

      CREATE TABLE auth.current_session (uid uuid);
      INSERT INTO auth.current_session VALUES (NULL);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT uid FROM auth.current_session LIMIT 1;
      $$;

      CREATE TABLE public.business_members (
        business_id uuid NOT NULL,
        user_id uuid NOT NULL,
        role text NOT NULL
      );

      CREATE TABLE public.products (
        id uuid PRIMARY KEY,
        business_id uuid NOT NULL,
        name text NOT NULL,
        price numeric NOT NULL DEFAULT 0,
        cost_price numeric NOT NULL DEFAULT 0,
        stock integer NOT NULL DEFAULT 0,
        min_stock integer NOT NULL DEFAULT 5,
        category text,
        archived_at timestamptz
      );

      CREATE OR REPLACE FUNCTION private.is_business_member(p_business uuid)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members
          WHERE business_id = p_business AND user_id = auth.uid()
        );
      $$;

      CREATE OR REPLACE FUNCTION private.can_manage_business(p_business uuid)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members
          WHERE business_id = p_business AND user_id = auth.uid() AND role IN ('owner', 'admin')
        );
      $$;

      CREATE OR REPLACE FUNCTION private.is_business_owner(p_business uuid)
      RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members
          WHERE business_id = p_business AND user_id = auth.uid() AND role = 'owner'
        );
      $$;

      CREATE OR REPLACE FUNCTION private.normalize_search_text(p_input text)
      RETURNS text LANGUAGE sql IMMUTABLE AS $$
        SELECT pg_catalog.btrim(
          pg_catalog.regexp_replace(
            pg_catalog.translate(
              pg_catalog.lower(COALESCE(p_input, '')),
              'áàäâãéèëêíìïîóòöôõúùüûñç',
              'aaaaaeeeeiiiiooooouuuunc'
            ),
            '[^a-z0-9]+',
            ' ',
            'g'
          )
        );
      $$;
    `);

    const migrationSql = readFileSync(
      resolve(ROOT, 'supabase/migrations/20261212000000_ai_inventory_summary_rpc.sql'),
      'utf8'
    );
    await pg.exec(migrationSql);

    const bizA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const bizB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const ownerA = '10000000-0000-4000-8000-000000000001';
    const adminA = '10000000-0000-4000-8000-000000000002';
    const empA = '10000000-0000-4000-8000-000000000003';
    const ownerB = '20000000-0000-4000-8000-000000000001';

    await pg.exec(`
      INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ('${bizA}', '${ownerA}', 'owner'),
        ('${bizA}', '${adminA}', 'admin'),
        ('${bizA}', '${empA}', 'employee'),
        ('${bizB}', '${ownerB}', 'owner');

      INSERT INTO public.products (id, business_id, name, price, cost_price, stock, min_stock, category, archived_at) VALUES
        -- Active, healthy stock (in_stock=1, low=0, out=0)
        ('11111111-1111-4111-8111-111111111111', '${bizA}', 'Martillo Pro', 450, 200, 20, 5, 'Ferretería', NULL),
        -- Active, low stock (stock=3 <= min_stock=5, stock > 0)
        ('22222222-2222-4222-8222-222222222222', '${bizA}', 'Destornillador', 150, 80, 3, 5, 'Ferretería', NULL),
        -- Active, out of stock (stock=0)
        ('33333333-3333-4333-8333-333333333333', '${bizA}', 'Taladro Pro', 3000, 1800, 0, 2, 'Eléctricas', NULL),
        -- Archived product (must NOT count in active registered_products or total_available_units)
        ('44444444-4444-4444-8444-444444444444', '${bizA}', 'Producto Viejo', 500, 250, 50, 5, 'Ferretería', now()),
        -- Different tenant (must NEVER leak into bizA)
        ('55555555-5555-4555-8555-555555555555', '${bizB}', 'Secreto Tenant B', 9999, 5000, 100, 5, 'Ferretería', NULL);
    `);

    const setUid = async (uid: string | null) => {
      await pg.query('UPDATE auth.current_session SET uid = $1', [uid]);
    };

    return { pg, bizA, bizB, ownerA, adminA, empA, ownerB, setUid };
  }

  it('9. Distinguishes registered products, total available units, out-of-stock, low-stock, and archived with strict RBAC & tenant isolation', async () => {
    const { pg, bizA, bizB, ownerA, adminA, empA, ownerB, setUid } =
      await setupInventorySummaryDb();

    // Owner sees full counts + retail/cost valuation + archived_products
    await setUid(ownerA);
    const ownerRes = await pg.query<{ summary: Record<string, unknown> }>(
      'SELECT public.ai_inventory_summary($1, NULL) AS summary',
      [bizA]
    );
    expect(ownerRes.rows[0].summary).toEqual({
      registered_products: 3,
      total_available_units: 23, // 20 + 3 + 0 (excludes archived 50 & bizB 100)
      in_stock_products: 2,
      out_of_stock_products: 1,
      low_stock_products: 1,
      attention_products: 2, // 1 low + 1 out
      categories_count: 2,
      archived_products: 1,
      total_retail_value: 9450, // 20*450 + 3*150
      total_cost_value: 4240, // 20*200 + 3*80
      category_filter: null,
    });

    // Category filter works accent-insensitively ("ferreteria" matches "Ferretería")
    const catRes = await pg.query<{ summary: Record<string, unknown> }>(
      'SELECT public.ai_inventory_summary($1, $2) AS summary',
      [bizA, 'ferreteria']
    );
    expect(catRes.rows[0].summary.registered_products).toBe(2);
    expect(catRes.rows[0].summary.total_available_units).toBe(23);
    expect(catRes.rows[0].summary.out_of_stock_products).toBe(0);
    expect(catRes.rows[0].summary.low_stock_products).toBe(1);
    expect(catRes.rows[0].summary.archived_products).toBe(1);

    // Admin sees valuation, but archived_products is hidden (owner-only)
    await setUid(adminA);
    const adminRes = await pg.query<{ summary: Record<string, unknown> }>(
      'SELECT public.ai_inventory_summary($1, NULL) AS summary',
      [bizA]
    );
    expect(adminRes.rows[0].summary.registered_products).toBe(3);
    expect(adminRes.rows[0].summary.total_available_units).toBe(23);
    expect(adminRes.rows[0].summary.total_retail_value).toBe(9450);
    expect(adminRes.rows[0].summary.total_cost_value).toBe(4240);
    expect(adminRes.rows[0].summary.archived_products).toBeNull();

    // Employee sees counts ONLY — valuation and archived_products are NULL
    await setUid(empA);
    const empRes = await pg.query<{ summary: Record<string, unknown> }>(
      'SELECT public.ai_inventory_summary($1, NULL) AS summary',
      [bizA]
    );
    expect(empRes.rows[0].summary.registered_products).toBe(3);
    expect(empRes.rows[0].summary.total_available_units).toBe(23);
    expect(empRes.rows[0].summary.out_of_stock_products).toBe(1);
    expect(empRes.rows[0].summary.low_stock_products).toBe(1);
    expect(empRes.rows[0].summary.total_retail_value).toBeNull();
    expect(empRes.rows[0].summary.total_cost_value).toBeNull();
    expect(empRes.rows[0].summary.archived_products).toBeNull();

    // Multi-tenant isolation: owner of bizB CANNOT read bizA
    await setUid(ownerB);
    await expect(
      pg.query('SELECT public.ai_inventory_summary($1, NULL)', [bizA])
    ).rejects.toThrow(/FORBIDDEN/);

    // Owner of bizB sees ONLY bizB
    const bizBRes = await pg.query<{ summary: Record<string, unknown> }>(
      'SELECT public.ai_inventory_summary($1, NULL) AS summary',
      [bizB]
    );
    expect(bizBRes.rows[0].summary.registered_products).toBe(1);
    expect(bizBRes.rows[0].summary.total_available_units).toBe(100);

    // Unauthenticated caller is rejected
    await setUid(null);
    await expect(
      pg.query('SELECT public.ai_inventory_summary($1, NULL)', [bizA])
    ).rejects.toThrow(/AUTH_REQUIRED/);

    // Privilege hardening: anon/PUBLIC cannot execute; authenticated can
    const privs = await pg.query<{ anon_exec: boolean; auth_exec: boolean }>(`
      SELECT
        has_function_privilege('anon', 'public.ai_inventory_summary(uuid, text)', 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', 'public.ai_inventory_summary(uuid, text)', 'EXECUTE') AS auth_exec
    `);
    expect(privs.rows[0].anon_exec).toBe(false);
    expect(privs.rows[0].auth_exec).toBe(true);

    await pg.close();
  });
});
