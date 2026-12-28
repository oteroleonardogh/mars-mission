import mongoose, { Schema } from 'mongoose';

import { INSTRUCTION_TYPE } from '../../shared/instruction-language.ts';
import {
  toProgram,
  toStoredInstruction,
  type InstructionRepository,
  type StoredInstruction,
} from './instruction.ts';

function isPositive(value: number): boolean {
  return value > 0;
}

const instructionSchema = new Schema<StoredInstruction>({
  program: {
    type: Number,
    required: true,
    validate: { validator: isPositive, message: 'Program should be > 0' },
  },
  line: {
    type: Number,
    required: true,
    validate: { validator: isPositive, message: 'Line should be > 0' },
  },
  type: { type: String, required: true, enum: Object.values(INSTRUCTION_TYPE) },
  path: { type: String },
  ETA: { type: Number },
});

// Same model name as the original app, so both read the "instructions" collection.
const InstructionModel = mongoose.model<StoredInstruction>('Instructions', instructionSchema);

/** Only the mission fields leave the database: no _id, no version key. */
const MISSION_FIELDS = { _id: 0, program: 1, line: 1, type: 1, path: 1, ETA: 1 } as const;

/**
 * Reads programs from MongoDB. Mongoose checks the documents it writes, not the ones it reads,
 * so every line is validated on its way out.
 */
export function createMongooseInstructionRepository(): InstructionRepository {
  return {
    async findNext(program, afterLine) {
      const document = await InstructionModel.findOne({ program, line: { $gt: afterLine } })
        .select(MISSION_FIELDS)
        .sort({ line: 1 })
        .lean<unknown>()
        .exec();
      return document === null ? null : toStoredInstruction(document);
    },

    async list(program) {
      const documents = await InstructionModel.find({ program })
        .select(MISSION_FIELDS)
        .sort({ line: 1 })
        .lean<unknown[]>()
        .exec();
      return documents.map(toStoredInstruction);
    },
  };
}

/**
 * Stores a program the first time the app starts against a database.
 * Returns false, and writes nothing, when the program is already there.
 */
export async function seedProgram(program: number, steps: unknown): Promise<boolean> {
  const alreadyLoaded = await InstructionModel.exists({ program, line: 1 });
  if (alreadyLoaded) return false;

  await InstructionModel.insertMany(toProgram(program, steps));
  return true;
}
