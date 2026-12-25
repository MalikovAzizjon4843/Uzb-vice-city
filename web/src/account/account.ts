import type { ComputedRef, ShallowRef } from 'vue';
import { computed, shallowRef } from 'vue';
import type { Problem, Profile, Result, Server } from './server';

export interface Account {
  /** Null for a guest and while the server cannot be reached. */
  readonly profile: Readonly<ShallowRef<Profile | null>>;
  readonly status: Readonly<ShallowRef<'loading' | 'online' | 'offline'>>;
  readonly signedIn: ComputedRef<boolean>;
  /** Asks the server again who is playing. */
  refresh(): Promise<void>;
  /** Each returns null when it worked. */
  signUp(nickname: string, password: string): Promise<Problem | null>;
  signIn(nickname: string, password: string): Promise<Problem | null>;
  signOut(): Promise<Problem | null>;
  buyCar(carId: string): Promise<Problem | null>;
  chooseCar(carId: string): Promise<Problem | null>;
  /** Takes a profile that came with another answer. Ignored when somebody else is signed in by now. */
  apply(profile: Profile): void;
}

export function createAccount(server: Server): Account {
  const profile = shallowRef<Profile | null>(null);
  const status = shallowRef<'loading' | 'online' | 'offline'>('loading');

  const take = (result: Result<Profile | null>): Problem | null => {
    if (result.ok) {
      profile.value = result.value;
      status.value = 'online';
      return null;
    }
    if (result.problem === 'offline') status.value = 'offline';
    // The session ended on the server, for example after 60 days.
    if (result.problem === 'not_signed_in') profile.value = null;
    return result.problem;
  };

  return {
    profile,
    status,
    signedIn: computed(() => profile.value !== null),
    async refresh() {
      take(await server.session());
    },
    apply(next) {
      if (profile.value?.nickname === next.nickname) profile.value = next;
    },
    signUp: async (nickname, password) => take(await server.signUp(nickname, password)),
    signIn: async (nickname, password) => take(await server.signIn(nickname, password)),
    signOut: async () => take(await server.signOut()),
    buyCar: async (carId) => take(await server.buyCar(carId)),
    chooseCar: async (carId) => take(await server.chooseCar(carId)),
  };
}
