// An absent override keeps the existing app tariff; null inherits the business value.
const courierTariffKeys = { price: "courierPrice", free: "courierFree", minimum: "courierMinimum" };

function ownDeliveryTerms(defaults, delivery) {
  const terms = { ...defaults, ...delivery };
  for (const [key, override] of Object.entries(courierTariffKeys)) {
    if (Object.hasOwn(delivery, override)) terms[key] = delivery[override] ?? defaults[key];
  }
  return terms;
}

module.exports = { courierTariffKeys, ownDeliveryTerms };
