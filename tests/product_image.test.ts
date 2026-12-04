import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ProductImage } from '../src/components/ui/ProductImage';
import { ProductRow } from '../src/components/ui/ProductRow';
import { supabase } from '../src/lib/supabaseClient';
import { productRepository } from '../src/repositories/productRepository';
import type { Product } from '../src/types/cuadralo';

describe('Global Default ProductImage (3D Cardboard Box)', () => {
  it('renders the centered 3D cardboard box on light gray background when no photo exists', () => {
    const html = renderToStaticMarkup(
      createElement(ProductImage, {
        src: undefined,
        alt: 'Arroz Selecto 5lb',
        className: 'h-12 w-12 rounded-[11px]',
      })
    );

    expect(html).toContain('bg-[#F4F5F7]');
    expect(html).toContain('flex items-center justify-center');
    expect(html).toContain('data-testid="default-product-box"');
    expect(html).not.toContain('<img');
    // No initials fallback
    expect(html).not.toContain('>AR<');
    expect(html).not.toContain('>A<');
  });

  it('automatically substitutes the box with <img> when a photo URL is added', () => {
    const withoutPhoto = renderToStaticMarkup(
      createElement(ProductImage, {
        src: null,
        alt: 'Café Molido',
        className: 'h-12 w-12',
      })
    );
    expect(withoutPhoto).toContain('data-testid="default-product-box"');
    expect(withoutPhoto).not.toContain('<img');

    const withPhoto = renderToStaticMarkup(
      createElement(ProductImage, {
        src: 'https://cdn.example.com/cafe.jpg',
        alt: 'Café Molido',
        className: 'h-12 w-12',
      })
    );
    expect(withPhoto).toContain('<img');
    expect(withPhoto).toContain('src="https://cdn.example.com/cafe.jpg"');
    expect(withPhoto).not.toContain('data-testid="default-product-box"');
  });

  it('renders the 3D cardboard box inside ProductRow when product.imageUrl is absent', () => {
    const sampleProduct: Product = {
      id: 'prod-1',
      name: 'Aceite Vegetal 1L',
      price: 195,
      stock: 12,
      minStock: 4,
      unit: 'Botella',
      category: 'Despensa',
    };

    const html = renderToStaticMarkup(
      createElement(ProductRow, {
        product: sampleProduct,
        mode: 'inventory',
      })
    );

    expect(html).toContain('data-testid="default-product-box"');
    expect(html).toContain('bg-[#F4F5F7]');
    expect(html).not.toContain('<img');
  });

  it('verifies all required modules import and use ProductImage consistently', () => {
    const filesUsingProductImage = [
      'src/components/ui/ProductRow.tsx',
      'src/components/ui/AIInsightCard.tsx',
      'src/screens/HomeScreen.tsx',
      'src/screens/NewSaleScreen.tsx',
      'src/screens/CheckoutScreen.tsx',
      'src/screens/ProductDetailScreen.tsx',
      'src/screens/AddProductScreen.tsx',
      'src/screens/EditProductScreen.tsx',
    ];

    for (const relPath of filesUsingProductImage) {
      const contents = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(contents).toContain('ProductImage');
    }
  });

  it('verifies productRepository.create stores null in Supabase instead of a default image URL', async () => {
    if (!supabase) {
      throw new Error('Supabase client must be initialized from .env');
    }
    const originalRpc = supabase.rpc.bind(supabase);
    let capturedParams: Record<string, unknown> | null = null;

    (supabase as unknown as { rpc: unknown }).rpc = async (
      fnName: string,
      params: Record<string, unknown>
    ) => {
      expect(fnName).toBe('create_product_with_initial_stock');
      capturedParams = params;
      return {
        data: {
          product: {
            id: 'prod-db-1',
            business_id: 'biz-1',
            name: 'Producto Sin Foto',
            price: 100,
            stock: 5,
            min_stock: 2,
            unit: 'Unidad',
            category: 'Otros',
            image_url: null,
            image_storage_path: null,
            barcode: null,
            cost_price: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          movement: null,
        },
        error: null,
      };
    };

    try {
      const { product } = await productRepository.create('biz-1', {
        name: 'Producto Sin Foto',
        price: 100,
        stock: 5,
        minStock: 2,
      });

      expect(capturedParams).not.toBeNull();
      expect((capturedParams as unknown as Record<string, unknown>).p_image_url).toBeNull();
      expect(product.imageUrl).toBeUndefined();
    } finally {
      (supabase as unknown as { rpc: unknown }).rpc = originalRpc;
    }
  });
});
