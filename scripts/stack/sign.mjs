// מפתח service_role מקומי בלבד, לפי הסוד הזמני של הריצה הזאת
import { createHmac } from 'node:crypto'
const b = (x) => Buffer.from(x).toString('base64url'), h = b('{"alg":"HS256","typ":"JWT"}') + '.' + b(JSON.stringify({ role: process.argv[3], iss: 'supabase', iat: 1, exp: 4000000000 }))
console.log(h + '.' + createHmac('sha256', process.argv[2]).update(h).digest('base64url'))
