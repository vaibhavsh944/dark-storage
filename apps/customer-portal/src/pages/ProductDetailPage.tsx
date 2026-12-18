import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { StorefrontProductDto } from '@dark-storage/shared';
import { customerApiFetch } from '../api/client.js';
import { useCartStore } from '../stores/cartStore.js';

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [product, setProduct] = useState<StorefrontProductDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState<number>(1);
  const [added, setAdded] = useState<boolean>(false);

  const addItem = useCartStore((s) => s.addItem);

  useEffect(() => {
    async function loadProduct() {
      if (!slug) return;
      setLoading(true);
      setError(null);
      try {
        const res = await customerApiFetch<{ product: StorefrontProductDto }>(
          `/api/storefront/products/${slug}`
        );
        setProduct(res.product);
      } catch (err: any) {
        setError(err?.message || 'Product not found');
      } finally {
        setLoading(false);
      }
    }
    loadProduct();
  }, [slug]);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: '3rem' }}>Loading product details...</div>;
  }

  if (error || !product) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
        <h2 style={{ marginBottom: '1rem' }}>Product Not Found</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>{error}</p>
        <Link to="/" className="btn btn-primary">
          Back to Store
        </Link>
      </div>
    );
  }

  const formatPrice = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

  const handleAdd = () => {
    addItem(
      {
        sku: product.sku,
        slug: product.slug,
        name: product.name,
        retailPricePaise: product.retail_price_paise,
        imageUrl: product.image_url
      },
      qty
    );
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  return (
    <div>
      <div style={{ marginBottom: '1.5rem' }}>
        <Link to="/" style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          ← Back to all products
        </Link>
      </div>

      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2.5rem', padding: '2.5rem' }}>
        <div style={{ height: '360px', background: '#f8fafc', borderRadius: 'var(--radius)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {product.image_url ? (
            <img src={product.image_url} alt={product.name} style={{ maxWidth: '90%', maxHeight: '90%', objectFit: 'contain' }} />
          ) : (
            <span style={{ fontSize: '5rem', color: '#94a3b8' }}>📦</span>
          )}
        </div>

        <div>
          {product.category && (
            <span className="badge badge-unavailable" style={{ marginBottom: '0.5rem' }}>
              {product.category}
            </span>
          )}

          <h1 style={{ fontSize: '2rem', fontWeight: 800, margin: '0.5rem 0 1rem 0' }}>{product.name}</h1>

          <div style={{ marginBottom: '1.5rem' }}>
            <span style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--primary)' }}>
              {formatPrice(product.retail_price_paise)}
            </span>
          </div>

          <div style={{ marginBottom: '1.5rem' }}>
            {product.in_stock ? (
              <span className="badge badge-in-stock" style={{ fontSize: '0.85rem', padding: '0.3rem 0.75rem' }}>
                ● In Stock
              </span>
            ) : (
              <span className="badge badge-unavailable" style={{ fontSize: '0.85rem', padding: '0.3rem 0.75rem' }}>
                Currently Unavailable
              </span>
            )}
          </div>

          <p style={{ color: 'var(--text-muted)', lineHeight: 1.7, marginBottom: '2rem' }}>
            {product.description || 'Quality product fulfilled directly from our hyper-local temperature-controlled dark store facility.'}
          </p>

          {product.in_stock ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  style={{ padding: '0.6rem 1rem', fontSize: '1.1rem', fontWeight: 600 }}
                >
                  -
                </button>
                <span style={{ padding: '0.6rem 1rem', minWidth: '40px', textAlign: 'center', fontWeight: 600 }}>
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => q + 1)}
                  style={{ padding: '0.6rem 1rem', fontSize: '1.1rem', fontWeight: 600 }}
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={handleAdd}
                className="btn btn-primary"
                style={{ padding: '0.75rem 2rem', fontSize: '1rem' }}
              >
                {added ? '✓ Added to Cart' : 'Add to Cart'}
              </button>
            </div>
          ) : (
            <div>
              <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
                This item is currently out of stock. You can submit a restock demand signal so our warehouse managers can replenish it.
              </p>
              <Link to={`/request-item?sku=${product.sku}`} className="btn btn-primary">
                Request Restock for this Item
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
