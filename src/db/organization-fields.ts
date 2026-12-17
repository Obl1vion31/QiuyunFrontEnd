import { z } from 'zod';
const reference = z.strictObject({
  label: z.string().trim().min(1, '请填写资料名称。').max(60),
  url: z
    .string()
    .trim()
    .max(2000)
    .pipe(z.url({ protocol: /^https?$/i })),
});
export const positionFields = {
  responsibilities: z.string().trim().min(1, '请填写岗位职责。').max(1800),
  deliverables: z.string().trim().min(1, '请填写主要交付。').max(1000),
  collaboration: z.string().trim().min(1, '请填写协作关系。').max(1000),
  references: z.array(reference).max(8),
};
