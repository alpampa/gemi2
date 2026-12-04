"use client";

import { useDeviceLayout } from "@/hooks/useDeviceLayout";

/**
 * CİHAZ PROFİLİ SENKRONU
 *
 * Kullanıcıya "mobil mi masaüstü mü" diye SORULMAZ. Uygulama, açıldığı cihazı
 * kendisi algılar: `useDeviceLayout` görünüm genişliği ile girdi yeteneğini
 * (dokunma/fare) birleştirir ve kök öğeye `data-device="phone|tablet|desktop"`
 * değerini yazar. Yerleşimin kendisi CSS kırılımlarıyla (sm/md/lg) yapılır; bu
 * işaret cihaza özel ince ayarlar ve hata ayıklama için tek doğruluk kaynağıdır.
 */
export function DeviceProfileSync() {
  useDeviceLayout();
  return null;
}
