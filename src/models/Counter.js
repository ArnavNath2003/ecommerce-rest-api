import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema({
  _id: { type: String },
  value: { type: Number, default: 0 },
});

export const Counter = mongoose.model('Counter', counterSchema);

/**
 * Returns the next number of a named sequence: 1, 2, 3 and so on. $inc is atomic in
 * MongoDB, so two requests arriving together can never be given the same number.
 */
export async function nextSequenceValue(name) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  return counter.value;
}
