import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { StorefrontProductDto } from '@dark-storage/shared';
import { customerApiFetch } from '../api/client.js';
import { useCartStore } from '../stores/cartStore.js';

export const CatalogPage: React.FC = () => {
  const [products, setProducts] = useState<StorefrontProductDto[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const addItem = useCartStore((s) => s.addItem);
  const [addedSku, setAddedSku] = useState<string | null>(null);

  const loadCatalog = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.append('q', search.trim());
      if (selectedCategory !== 'ALL') params.append('category', selectedCategory);

      const res = await customerApiFetch<{ products: StorefrontProductDto[] }>(
        `/api/storefront/catalog?${params.toString()}`
      );
      setProducts(res.products || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadCatalog();
    }, 250);
    return () => clearTimeout(timer);
  }, [search, selectedCategory]);

  const categories = ['ALL', ...Array.from(new Set(products.map((p) => p.category).filter(Boolean)))];

  const handleAddToCart = (p: StorefrontProductDto) => {
    addItem({
      sku: p.sku,
      slug: p.slug,
      name: p.name,
      retailPricePaise: p.retail_price_paise,
      imageUrl: p.image_url
    });
    setAddedSku(p.sku);
    setTimeout(() => setAddedSku(null), 1500);
  };

  const formatPrice = (paise: number) => {
    return `₹${(paise / 100).toFixed(2)}`;
  };

  return (
    <div>
      <div style={{ marginBottom: '2rem' }}>
        <h1 style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--text-main)', marginBottom: '0.5rem' }}>
          Fresh Grocery & Essentials
        </h1>
        <p style={{ color: 'var(--text-muted)' }}>
          Delivered in minutes directly from your local dark store. Authoritative live inventory.
        </p>
      </div>

      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem', alignItems: 'center' }}>
        <input
          type="text"
          className="form-input"
          placeholder="Search products by name or category..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ maxWidth: '380px' }}
        />

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={selectedCategory === cat ? 'btn btn-primary' : 'btn btn-outline'}
              style={{ padding: '0.35rem 0.8rem', fontSize: '0.85rem' }}
            >
              {cat === 'ALL' ? 'All Categories' : cat}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
          <p>Loading available inventory...</p>
        </div>
      ) : products.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '3rem' }}>
          <h3 style={{ marginBottom: '0.5rem' }}>No products currently in stock matching your filter</h3>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
            Looking for something specific that is out of stock?
          </p>
          <Link to="/request-item" className="btn btn-primary">
            Request an Unavailable Item
          </Link>
        </div>
      ) : (
        <div className="product-grid">
          {products.map((p) => (
            <div key={p.sku} className="product-card">
              <Link to={`/products/${p.slug}`} className="product-image-box">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} className="product-image" />
                ) : (
                  <span className="product-image-fallback">📦</span>
                )}
              </Link>
              <div className="product-body">
                {p.category && <span className="product-category">{p.category}</span>}
                <Link to={`/products/${p.slug}`}>
                  <h3 className="product-title">{p.name}</h3>
                </Link>
                {p.description && <p className="product-desc">{p.description}</p>}

                <div style={{ marginBottom: '0.75rem' }}>
                  <span className="badge badge-in-stock">● In Stock</span>
                </div>

                <div className="product-footer">
                  <span className="product-price">{formatPrice(p.retail_price_paise)}</span>
                  <button
                    onClick={() => handleAddToCart(p)}
                    className="btn btn-primary"
                    style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
                  >
                    {addedSku === p.sku ? '✓ Added' : '+ Add'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
