import React, { useState, useEffect } from 'react';
import { StorefrontProductDto } from '@dark-storage/shared';
import { apiFetch } from '../api/client.js';

export const StorefrontAdminPage: React.FC = () => {
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Edit modal
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [publicName, setPublicName] = useState('');
  const [retailPriceRupees, setRetailPriceRupees] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadProducts = async () => {
    setLoading(true);
    setError(null);
    try {
      // Load all products + published storefront catalog in 2 clean requests (no per-SKU 404s)
      const [res, catalogRes] = await Promise.all([
        apiFetch<{ items: any[] }>('/api/products?page_size=100'),
        apiFetch<{ products: StorefrontProductDto[] }>('/api/storefront/catalog?limit=100').catch(() => ({ products: [] as StorefrontProductDto[] }))
      ]);
      const allProds = res.items || [];
      const catalogMap = new Map((catalogRes.products || []).map((sf) => [sf.sku.toUpperCase(), sf]));

      const withStorefront = allProds.map((p: any) => ({
        ...p,
        storefront: catalogMap.get(String(p.sku).toUpperCase()) || null
      }));
      setProducts(withStorefront);
    } catch (err: any) {
      setError(err?.message || 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const openEditModal = (p: any) => {
    setEditingProduct(p);
    setPublicName(p.storefront?.name || p.name);
    const basePaise = p.storefront?.retail_price_paise ?? p.price_paise ?? 0;
    setRetailPriceRupees((basePaise / 100).toFixed(2));
    setDescription(p.storefront?.description || '');
    setImageUrl(p.storefront?.image_url || '');
    setIsPublished(p.storefront ? Boolean(p.storefront.in_stock !== undefined) : false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    const paise = Math.round(parseFloat(retailPriceRupees) * 100);
    if (isNaN(paise) || paise < 0) {
      setError('Please enter a valid retail price');
      setSaving(false);
      return;
    }

    try {
      await apiFetch(`/api/storefront/products/${encodeURIComponent(editingProduct.sku)}`, {
        method: 'PUT',
        body: JSON.stringify({
          public_name: publicName.trim(),
          retail_price_paise: paise,
          description: description.trim() || undefined,
          image_url: imageUrl.trim() || undefined,
          is_published: isPublished ? 1 : 0
        })
      });

      setSuccess(`Updated storefront details for ${editingProduct.sku}`);
      setEditingProduct(null);
      loadProducts();
    } catch (err: any) {
      setError(err?.message || 'Failed to update storefront product');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: '1.5rem', maxWidth: '1200px', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800 }}>Storefront Catalogue & Retail Pricing</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Manager control to publish/unpublish items, set customer retail selling prices (separate from valuation cost), and edit public descriptions.
        </p>
      </div>

      {error && <div className="alert alert-danger" style={{ marginBottom: '1rem' }}>{error}</div>}
      {success && <div className="alert alert-success" style={{ marginBottom: '1rem' }}>{success}</div>}

      <div className="table-container">
        <table className="table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Public Store Name</th>
              <th>Category</th>
              <th>Cost Price</th>
              <th>Customer Retail Price</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                  Loading catalogue...
                </td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                  No products found.
                </td>
              </tr>
            ) : (
              products.map((p) => {
                const costPaise = p.price_paise ?? 0;
                const retailPaise = p.storefront?.retail_price_paise ?? costPaise;
                return (
                  <tr key={p.sku}>
                    <td style={{ fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{p.sku}</td>
                    <td>
                      <strong>{p.storefront?.name || p.name}</strong>
                    </td>
                    <td><span className="badge badge-secondary">{p.category}</span></td>
                    <td style={{ color: 'var(--text-secondary)' }}>₹{(costPaise / 100).toFixed(2)}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                      ₹{(retailPaise / 100).toFixed(2)}
                    </td>
                    <td>
                      {p.storefront ? (
                        <span className="badge badge-success">Published</span>
                      ) : (
                        <span className="badge badge-secondary">Unpublished</span>
                      )}
                    </td>
                    <td>
                      <button
                        onClick={() => openEditModal(p)}
                        className="btn btn-secondary"
                        style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
                      >
                        Edit Storefront
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Modal */}
      {editingProduct && (
        <div className="modal-backdrop">
          <div className="modal-content" style={{ maxWidth: '500px', width: '90%' }}>
            <h3 style={{ marginBottom: '1rem', fontWeight: 700 }}>
              Edit Storefront: {editingProduct.sku}
            </h3>

            <form onSubmit={handleSave}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  Public Display Name
                </label>
                <input
                  type="text"
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={publicName}
                  onChange={(e) => setPublicName(e.target.value)}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  Customer Retail Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="input-field"
                  style={{ width: '100%' }}
                  value={retailPriceRupees}
                  onChange={(e) => setRetailPriceRupees(e.target.value)}
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Valuation cost is ₹{(editingProduct.price_paise / 100).toFixed(2)}. Retail selling price is stored separately.
                </span>
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  Product Description
                </label>
                <textarea
                  className="input-field"
                  rows={2}
                  style={{ width: '100%' }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.35rem' }}>
                  Image URL (Optional)
                </label>
                <input
                  type="text"
                  className="input-field"
                  style={{ width: '100%' }}
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="/img/product.png"
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.5rem' }}>
                <input
                  type="checkbox"
                  id="pubToggle"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <label htmlFor="pubToggle" style={{ fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer' }}>
                  Publish product to customer storefront catalogue
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" onClick={() => setEditingProduct(null)} className="btn btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn btn-primary">
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
