"use client";

import { useState } from "react";
import { Package } from "lucide-react";
import { Gallery } from "../storefront/Controls";
import { CartStepper } from "../storefront/CartStepper";
import { Button } from "../ui/Button";
import { formatKZT } from "../../lib/format";
import { getProductPhotos } from "../../lib/storeProduct";
import { combinationKey } from "../../lib/catalogVariants";
import { maxQuantity } from "../../lib/pwaCart";
import { Labels, Price } from "./Cart";
import type { Product } from "./Renderer";

export function PurchaseDetails({
  product,
  shop,
  busy,
  quantityInCart,
  allowedPhoto,
  onAdd,
}: {
  product: Product;
  shop: boolean;
  busy?: boolean;
  quantityInCart?: (id: string) => number;
  allowedPhoto?: (url: string) => boolean;
  onAdd: (id: string, quantity: number, price: number) => void;
}) {
  const config = product.catalog_variants;
  const [selection, select] = useState(
    () => config?.parameters.map((p) => p.values[0]?.id) ?? [],
  );
  const [quantity, setQuantity] = useState(1);
  const [broken, hide] = useState<string[]>([]);
  const variant = config?.variants.find(
    (v) => combinationKey(v.values) === combinationKey(selection),
  );
  const needsVariant = !!config?.parameters.length;
  const disabled =
    needsVariant &&
    (!variant || variant.available === false || variant.stock === 0);
  const unit = variant?.price ?? product.price;
  const id = variant?.id ?? product.id;
  const pending = quantityInCart?.(id) ?? 0;
  const limit = Math.min(maxQuantity, variant?.stock ?? maxQuantity);
  const photos = [
    ...new Set([
      ...(variant?.photo ? [variant.photo] : []),
      ...getProductPhotos(product),
    ]),
  ].filter(
    (url) => !broken.includes(url) && (!allowedPhoto || allowedPhoto(url)),
  );
  return (
    <>
      {photos.length ? (
        <div
          onErrorCapture={(e) => {
            const img = e.target;
            if (img instanceof HTMLImageElement)
              hide((old) => [...old, img.getAttribute("src") ?? ""]);
          }}
        >
          <Gallery key={photos.join()} photos={photos} name={product.name} />
        </div>
      ) : (
        <Package size={42} />
      )}
      <div className="pc-meta">
        {[product.category, product.duration_label].filter(Boolean).join(" · ")}{" "}
        <Labels p={product} />
      </div>
      <Price product={{ ...product, price: unit }} />
      {product.description && <p>{product.description}</p>}
      {config?.parameters.map((p, index) => (
        <div key={p.id} className="pc-options">
          <strong>{p.name}</strong>
          <div className="pc-choices">
            {p.values.map((v) => (
              <button
                type="button"
                key={v.id}
                aria-pressed={selection[index] === v.id}
                onClick={() => {
                  select((old) =>
                    old.map((value, i) => (i === index ? v.id : value)),
                  );
                  setQuantity(1);
                }}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {disabled && <p role="status">Этот вариант недоступен</p>}
      {shop && (
        <>
          <div className="pc-step">
            <CartStepper
              name={product.name}
              quantity={quantity}
              minimum={quantity === 1}
              limit={disabled || quantity + pending >= limit}
              minus={() => setQuantity((q) => Math.max(1, q - 1))}
              plus={() => setQuantity((q) => Math.min(limit, q + 1))}
            />
          </div>
          <Button
            className="pc-main"
            disabled={disabled || quantity + pending > limit || busy}
            onClick={() => onAdd(id, quantity, unit)}
          >
            В корзину · {formatKZT(unit * quantity)}
          </Button>
        </>
      )}
    </>
  );
}
