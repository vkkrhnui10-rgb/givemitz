// Task 5 part 7: attacks against the real local stack (stack-attack/). CI has no stack, so the stack tests skip there;
// the upload normalizer test needs no stack and always runs. F-xx tests are expected failures ({ todo }) until fixed.
import './stack-attack/upload-normalize.test.mjs'
import './stack-attack/held.test.mjs'
import './stack-attack/matrix.test.mjs'
import './stack-attack/f01-quiz-public-names.test.mjs'
import './stack-attack/f02-recovery-replay.test.mjs'
import './stack-attack/f03-invalid-text-503.test.mjs'
