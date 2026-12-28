export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      assets: {
        Row: {
          bytes: number | null;
          checked_at: string | null;
          checked_object: string | null;
          content_ok: boolean | null;
          content_type: string;
          created_at: string;
          deleted_at: string | null;
          expires_at: string;
          finalized_at: string | null;
          id: string;
          object_path: string;
          operation_id: string;
          owner_id: string;
          purpose: string;
          request_hash: string;
          reserved_bytes: number;
          status: string;
          upload_signed_at: string | null;
          variant: string;
        };
        ComputedFields: never;
        Insert: {
          bytes?: number | null;
          checked_at?: string | null;
          checked_object?: string | null;
          content_ok?: boolean | null;
          content_type: string;
          created_at?: string;
          deleted_at?: string | null;
          expires_at: string;
          finalized_at?: string | null;
          id: string;
          object_path: string;
          operation_id: string;
          owner_id: string;
          purpose: string;
          request_hash: string;
          reserved_bytes: number;
          status?: string;
          upload_signed_at?: string | null;
          variant: string;
        };
        Update: {
          bytes?: number | null;
          checked_at?: string | null;
          checked_object?: string | null;
          content_ok?: boolean | null;
          content_type?: string;
          created_at?: string;
          deleted_at?: string | null;
          expires_at?: string;
          finalized_at?: string | null;
          id?: string;
          object_path?: string;
          operation_id?: string;
          owner_id?: string;
          purpose?: string;
          request_hash?: string;
          reserved_bytes?: number;
          status?: string;
          upload_signed_at?: string | null;
          variant?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'assets_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      body_entries: {
        Row: {
          body_fat: number | null;
          created_at: string;
          deleted_at: string | null;
          external_id: string | null;
          id: string;
          local_date: string;
          measured_at: string;
          measurements: NonNullable<Json>;
          notes: string;
          owner_id: string;
          revision: number;
          source: string | null;
          source_app: string | null;
          timezone: string;
          updated_at: string;
          weight_kg: number | null;
        };
        ComputedFields: never;
        Insert: {
          body_fat?: number | null;
          created_at?: string;
          deleted_at?: string | null;
          external_id?: string | null;
          id: string;
          local_date: string;
          measured_at: string;
          measurements?: NonNullable<Json>;
          notes?: string;
          owner_id: string;
          revision?: number;
          source?: string | null;
          source_app?: string | null;
          timezone: string;
          updated_at?: string;
          weight_kg?: number | null;
        };
        Update: {
          body_fat?: number | null;
          created_at?: string;
          deleted_at?: string | null;
          external_id?: string | null;
          id?: string;
          local_date?: string;
          measured_at?: string;
          measurements?: NonNullable<Json>;
          notes?: string;
          owner_id?: string;
          revision?: number;
          source?: string | null;
          source_app?: string | null;
          timezone?: string;
          updated_at?: string;
          weight_kg?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'body_entries_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      body_entry_revisions: {
        Row: {
          body_entry_id: string;
          created_at: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          body_entry_id: string;
          created_at?: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          snapshot: NonNullable<Json>;
        };
        Update: {
          body_entry_id?: string;
          created_at?: string;
          operation_id?: string;
          owner_id?: string;
          revision?: number;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'body_entry_revisions_body_entry_id_fkey';
            columns: ['body_entry_id'];
            isOneToOne: false;
            referencedRelation: 'body_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'body_entry_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      consent_events: {
        Row: {
          decision: string;
          id: string;
          owner_id: string;
          purpose: string;
          recorded_at: string;
          source: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          decision: string;
          id?: string;
          owner_id: string;
          purpose: string;
          recorded_at?: string;
          source: string;
          version: string;
        };
        Update: {
          decision?: string;
          id?: string;
          owner_id?: string;
          purpose?: string;
          recorded_at?: string;
          source?: string;
          version?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'consent_events_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      exercises: {
        Row: {
          aliases: string[];
          archived: boolean;
          created_at: string;
          equipment: string;
          id: string;
          instructions: string;
          load_basis: string;
          logging_type: string;
          multiplier: number;
          name: string;
          owner_id: string | null;
          primary_muscles: string[];
          secondary_muscles: string[];
          source: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          aliases?: string[];
          archived?: boolean;
          created_at?: string;
          equipment: string;
          id: string;
          instructions: string;
          load_basis: string;
          logging_type: string;
          multiplier: number;
          name: string;
          owner_id?: string | null;
          primary_muscles: string[];
          secondary_muscles?: string[];
          source?: string;
          version: number;
        };
        Update: {
          aliases?: string[];
          archived?: boolean;
          created_at?: string;
          equipment?: string;
          id?: string;
          instructions?: string;
          load_basis?: string;
          logging_type?: string;
          multiplier?: number;
          name?: string;
          owner_id?: string | null;
          primary_muscles?: string[];
          secondary_muscles?: string[];
          source?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'exercises_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      food_catalogue_aliases: {
        Row: {
          alias: string;
          id: number;
          language: string;
          licence: string;
          off_id: string | null;
          usda_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          alias: string;
          id?: never;
          language: string;
          licence?: string;
          off_id?: string | null;
          usda_id?: string | null;
        };
        Update: {
          alias?: string;
          id?: never;
          language?: string;
          licence?: string;
          off_id?: string | null;
          usda_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'food_catalogue_aliases_off_id_fkey';
            columns: ['off_id'];
            isOneToOne: false;
            referencedRelation: 'food_source_off';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'food_catalogue_aliases_usda_id_fkey';
            columns: ['usda_id'];
            isOneToOne: false;
            referencedRelation: 'food_source_usda';
            referencedColumns: ['id'];
          },
        ];
      };
      food_favourites: {
        Row: {
          created_at: string;
          kind: string;
          owner_id: string;
          subject_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          kind: string;
          owner_id: string;
          subject_id: string;
        };
        Update: {
          created_at?: string;
          kind?: string;
          owner_id?: string;
          subject_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'food_favourites_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      food_revisions: {
        Row: {
          created_at: string;
          food_id: string;
          owner_id: string | null;
          snapshot: NonNullable<Json>;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          food_id: string;
          owner_id?: string | null;
          snapshot: NonNullable<Json>;
          version: number;
        };
        Update: {
          created_at?: string;
          food_id?: string;
          owner_id?: string | null;
          snapshot?: NonNullable<Json>;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'food_revisions_food_id_fkey';
            columns: ['food_id'];
            isOneToOne: false;
            referencedRelation: 'foods';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'food_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      food_source_off: {
        Row: {
          barcode: string;
          brand: string;
          contents_licence: string;
          created_at: string;
          id: string;
          last_modified: string | null;
          licence: string;
          name: string;
          nutrients: NonNullable<Json>;
          pack_quantity: string | null;
          portions: NonNullable<Json>;
          reference_quantity: number;
          reference_unit: string;
          retrieved_on: string;
          review_rules: string;
          review_sampled: boolean;
          source: string;
          source_checksum: string;
          source_url: string;
          source_version: string;
        };
        ComputedFields: never;
        Insert: {
          barcode: string;
          brand?: string;
          contents_licence?: string;
          created_at?: string;
          id: string;
          last_modified?: string | null;
          licence?: string;
          name: string;
          nutrients: NonNullable<Json>;
          pack_quantity?: string | null;
          portions?: NonNullable<Json>;
          reference_quantity?: number;
          reference_unit?: string;
          retrieved_on: string;
          review_rules: string;
          review_sampled?: boolean;
          source?: string;
          source_checksum: string;
          source_url: string;
          source_version: string;
        };
        Update: {
          barcode?: string;
          brand?: string;
          contents_licence?: string;
          created_at?: string;
          id?: string;
          last_modified?: string | null;
          licence?: string;
          name?: string;
          nutrients?: NonNullable<Json>;
          pack_quantity?: string | null;
          portions?: NonNullable<Json>;
          reference_quantity?: number;
          reference_unit?: string;
          retrieved_on?: string;
          review_rules?: string;
          review_sampled?: boolean;
          source?: string;
          source_checksum?: string;
          source_url?: string;
          source_version?: string;
        };
        Relationships: [];
      };
      food_source_usda: {
        Row: {
          category: string | null;
          created_at: string;
          dataset: string;
          fdc_id: number;
          id: string;
          licence: string;
          name: string;
          nutrients: NonNullable<Json>;
          portions: NonNullable<Json>;
          reference_quantity: number;
          reference_unit: string;
          retrieved_on: string;
          review_rules: string;
          review_sampled: boolean;
          selection_rule: string;
          source: string;
          source_checksum: string;
          source_url: string;
          source_version: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string | null;
          created_at?: string;
          dataset: string;
          fdc_id: number;
          id: string;
          licence?: string;
          name: string;
          nutrients: NonNullable<Json>;
          portions?: NonNullable<Json>;
          reference_quantity?: number;
          reference_unit?: string;
          retrieved_on: string;
          review_rules: string;
          review_sampled?: boolean;
          selection_rule: string;
          source?: string;
          source_checksum: string;
          source_url: string;
          source_version: string;
        };
        Update: {
          category?: string | null;
          created_at?: string;
          dataset?: string;
          fdc_id?: number;
          id?: string;
          licence?: string;
          name?: string;
          nutrients?: NonNullable<Json>;
          portions?: NonNullable<Json>;
          reference_quantity?: number;
          reference_unit?: string;
          retrieved_on?: string;
          review_rules?: string;
          review_sampled?: boolean;
          selection_rule?: string;
          source?: string;
          source_checksum?: string;
          source_url?: string;
          source_version?: string;
        };
        Relationships: [];
      };
      foods: {
        Row: {
          aliases: string[];
          archived: boolean;
          brand: string;
          created_at: string;
          id: string;
          micronutrients: NonNullable<Json>;
          name: string;
          nutrients: NonNullable<Json>;
          owner_id: string | null;
          reference_quantity: number;
          reference_unit: string;
          servings: NonNullable<Json>;
          source: string;
          source_version: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          aliases?: string[];
          archived?: boolean;
          brand?: string;
          created_at?: string;
          id: string;
          micronutrients?: NonNullable<Json>;
          name: string;
          nutrients: NonNullable<Json>;
          owner_id?: string | null;
          reference_quantity: number;
          reference_unit: string;
          servings?: NonNullable<Json>;
          source: string;
          source_version: string;
          version?: number;
        };
        Update: {
          aliases?: string[];
          archived?: boolean;
          brand?: string;
          created_at?: string;
          id?: string;
          micronutrients?: NonNullable<Json>;
          name?: string;
          nutrients?: NonNullable<Json>;
          owner_id?: string | null;
          reference_quantity?: number;
          reference_unit?: string;
          servings?: NonNullable<Json>;
          source?: string;
          source_version?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'foods_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      goal_revisions: {
        Row: {
          created_at: string;
          goal_id: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          goal_id: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          snapshot: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          goal_id?: string;
          operation_id?: string;
          owner_id?: string;
          revision?: number;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'goal_revisions_goal_id_fkey';
            columns: ['goal_id'];
            isOneToOne: false;
            referencedRelation: 'goals';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'goal_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      goals: {
        Row: {
          baseline: number;
          baseline_cutoff: string;
          baseline_set_id: string | null;
          created_at: string;
          deadline: string | null;
          deleted_at: string | null;
          exercise_id: string | null;
          exercise_version: number | null;
          fixed_load_kg: number | null;
          goal_type: string;
          id: string;
          load_basis: string | null;
          metric: string;
          name: string;
          notes: string;
          owner_id: string;
          range_max: number | null;
          range_min: number | null;
          revision: number;
          start_date: string;
          status: string;
          target: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          baseline: number;
          baseline_cutoff: string;
          baseline_set_id?: string | null;
          created_at?: string;
          deadline?: string | null;
          deleted_at?: string | null;
          exercise_id?: string | null;
          exercise_version?: number | null;
          fixed_load_kg?: number | null;
          goal_type: string;
          id: string;
          load_basis?: string | null;
          metric: string;
          name: string;
          notes?: string;
          owner_id: string;
          range_max?: number | null;
          range_min?: number | null;
          revision?: number;
          start_date: string;
          status?: string;
          target: number;
          updated_at?: string;
        };
        Update: {
          baseline?: number;
          baseline_cutoff?: string;
          baseline_set_id?: string | null;
          created_at?: string;
          deadline?: string | null;
          deleted_at?: string | null;
          exercise_id?: string | null;
          exercise_version?: number | null;
          fixed_load_kg?: number | null;
          goal_type?: string;
          id?: string;
          load_basis?: string | null;
          metric?: string;
          name?: string;
          notes?: string;
          owner_id?: string;
          range_max?: number | null;
          range_min?: number | null;
          revision?: number;
          start_date?: string;
          status?: string;
          target?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'goals_exercise_id_exercise_version_fkey';
            columns: ['exercise_id', 'exercise_version'];
            isOneToOne: false;
            referencedRelation: 'exercises';
            referencedColumns: ['id', 'version'];
          },
          {
            foreignKeyName: 'goals_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_allocations: {
        Row: {
          actor_id: string;
          charge_id: string;
          created_at: string;
          delta_paise: number;
          gym_id: string;
          id: string;
          member_id: string;
          operation_id: string;
          payment_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          charge_id: string;
          created_at?: string;
          delta_paise: number;
          gym_id: string;
          id?: string;
          member_id: string;
          operation_id: string;
          payment_id: string;
        };
        Update: {
          actor_id?: string;
          charge_id?: string;
          created_at?: string;
          delta_paise?: number;
          gym_id?: string;
          id?: string;
          member_id?: string;
          operation_id?: string;
          payment_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_allocations_gym_id_member_id_charge_id_fkey';
            columns: ['gym_id', 'member_id', 'charge_id'];
            isOneToOne: false;
            referencedRelation: 'gym_charges';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
          {
            foreignKeyName: 'gym_allocations_gym_id_member_id_payment_id_fkey';
            columns: ['gym_id', 'member_id', 'payment_id'];
            isOneToOne: false;
            referencedRelation: 'gym_payments';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_audit: {
        Row: {
          actor_id: string;
          created_at: string;
          detail: NonNullable<Json>;
          gym_id: string;
          id: string;
          kind: string;
          operation_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          detail: NonNullable<Json>;
          gym_id: string;
          id?: string;
          kind: string;
          operation_id: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          detail?: NonNullable<Json>;
          gym_id?: string;
          id?: string;
          kind?: string;
          operation_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_audit_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_charge_adjustments: {
        Row: {
          actor_id: string;
          charge_id: string;
          created_at: string;
          delta_paise: number;
          gym_id: string;
          id: string;
          member_id: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          charge_id: string;
          created_at?: string;
          delta_paise: number;
          gym_id: string;
          id: string;
          member_id: string;
          reason: string;
        };
        Update: {
          actor_id?: string;
          charge_id?: string;
          created_at?: string;
          delta_paise?: number;
          gym_id?: string;
          id?: string;
          member_id?: string;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_charge_adjustments_gym_id_member_id_charge_id_fkey';
            columns: ['gym_id', 'member_id', 'charge_id'];
            isOneToOne: false;
            referencedRelation: 'gym_charges';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_charges: {
        Row: {
          actor_id: string;
          amount_paise: number;
          created_at: string;
          due_on: string;
          gym_id: string;
          id: string;
          kind: string;
          label: string;
          member_id: string;
          membership_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount_paise: number;
          created_at?: string;
          due_on: string;
          gym_id: string;
          id: string;
          kind?: string;
          label: string;
          member_id: string;
          membership_id?: string | null;
        };
        Update: {
          actor_id?: string;
          amount_paise?: number;
          created_at?: string;
          due_on?: string;
          gym_id?: string;
          id?: string;
          kind?: string;
          label?: string;
          member_id?: string;
          membership_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_charges_gym_id_member_id_fkey';
            columns: ['gym_id', 'member_id'];
            isOneToOne: false;
            referencedRelation: 'gym_members';
            referencedColumns: ['gym_id', 'id'];
          },
          {
            foreignKeyName: 'gym_charges_gym_id_member_id_membership_id_fkey';
            columns: ['gym_id', 'member_id', 'membership_id'];
            isOneToOne: false;
            referencedRelation: 'gym_memberships';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_commands: {
        Row: {
          actor_id: string;
          created_at: string;
          gym_id: string;
          id: string;
          input_hash: string;
          kind: string;
          result: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          gym_id: string;
          id: string;
          input_hash: string;
          kind: string;
          result: NonNullable<Json>;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          gym_id?: string;
          id?: string;
          input_hash?: string;
          kind?: string;
          result?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_commands_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_correction_groups: {
        Row: {
          actor_id: string;
          created_at: string;
          gym_id: string;
          id: string;
          links: NonNullable<Json>;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          gym_id: string;
          id: string;
          links: NonNullable<Json>;
          reason: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          gym_id?: string;
          id?: string;
          links?: NonNullable<Json>;
          reason?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_correction_groups_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_freezes: {
        Row: {
          actor_id: string;
          created_at: string;
          decided_by: string | null;
          decision_reason: string | null;
          ended_early_on: string | null;
          ends_on: string;
          gym_id: string;
          id: string;
          member_id: string;
          membership_id: string;
          reason: string;
          requested_ends_on: string | null;
          revision: number;
          starts_on: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          decided_by?: string | null;
          decision_reason?: string | null;
          ended_early_on?: string | null;
          ends_on: string;
          gym_id: string;
          id: string;
          member_id: string;
          membership_id: string;
          reason: string;
          requested_ends_on?: string | null;
          revision?: number;
          starts_on: string;
          status: string;
          updated_at?: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          decided_by?: string | null;
          decision_reason?: string | null;
          ended_early_on?: string | null;
          ends_on?: string;
          gym_id?: string;
          id?: string;
          member_id?: string;
          membership_id?: string;
          reason?: string;
          requested_ends_on?: string | null;
          revision?: number;
          starts_on?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_freezes_gym_id_member_id_membership_id_fkey';
            columns: ['gym_id', 'member_id', 'membership_id'];
            isOneToOne: false;
            referencedRelation: 'gym_memberships';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_import_batches: {
        Row: {
          committed_at: string | null;
          committed_by: string | null;
          created_at: string;
          created_by: string;
          duplicate_count: number;
          error_count: number;
          file_name: string;
          gym_id: string;
          id: string;
          mode: string;
          preview_hash: string;
          result: Json | null;
          revision: number;
          row_count: number;
          rows: NonNullable<Json>;
          selection_hash: string | null;
          status: string;
          update_count: number;
          updated_at: string;
          valid_count: number;
        };
        ComputedFields: never;
        Insert: {
          committed_at?: string | null;
          committed_by?: string | null;
          created_at?: string;
          created_by: string;
          duplicate_count: number;
          error_count: number;
          file_name?: string;
          gym_id: string;
          id: string;
          mode: string;
          preview_hash: string;
          result?: Json | null;
          revision?: number;
          row_count: number;
          rows: NonNullable<Json>;
          selection_hash?: string | null;
          status?: string;
          update_count: number;
          updated_at?: string;
          valid_count: number;
        };
        Update: {
          committed_at?: string | null;
          committed_by?: string | null;
          created_at?: string;
          created_by?: string;
          duplicate_count?: number;
          error_count?: number;
          file_name?: string;
          gym_id?: string;
          id?: string;
          mode?: string;
          preview_hash?: string;
          result?: Json | null;
          revision?: number;
          row_count?: number;
          rows?: NonNullable<Json>;
          selection_hash?: string | null;
          status?: string;
          update_count?: number;
          updated_at?: string;
          valid_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_import_batches_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_members: {
        Row: {
          age_status: string;
          archived: boolean;
          created_at: string;
          email: string | null;
          external_id: string | null;
          gym_id: string;
          id: string;
          joined_on: string;
          linked_user_id: string | null;
          name: string;
          notes: string;
          notice_version: string;
          number: number;
          phone: string | null;
          revision: number;
          tags: string[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          age_status: string;
          archived?: boolean;
          created_at?: string;
          email?: string | null;
          external_id?: string | null;
          gym_id: string;
          id: string;
          joined_on: string;
          linked_user_id?: string | null;
          name: string;
          notes?: string;
          notice_version: string;
          number: number;
          phone?: string | null;
          revision?: number;
          tags?: string[];
          updated_at?: string;
        };
        Update: {
          age_status?: string;
          archived?: boolean;
          created_at?: string;
          email?: string | null;
          external_id?: string | null;
          gym_id?: string;
          id?: string;
          joined_on?: string;
          linked_user_id?: string | null;
          name?: string;
          notes?: string;
          notice_version?: string;
          number?: number;
          phone?: string | null;
          revision?: number;
          tags?: string[];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_members_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'gym_members_linked_user_id_fkey';
            columns: ['linked_user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_memberships: {
        Row: {
          actor_id: string;
          cancel_reason: string | null;
          cancelled_on: string | null;
          created_at: string;
          ends_on: string;
          gym_id: string;
          id: string;
          member_id: string;
          original_ends_on: string;
          plan_id: string;
          plan_version: number;
          renewal_of: string | null;
          revision: number;
          snapshot: NonNullable<Json>;
          starts_on: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          cancel_reason?: string | null;
          cancelled_on?: string | null;
          created_at?: string;
          ends_on: string;
          gym_id: string;
          id: string;
          member_id: string;
          original_ends_on: string;
          plan_id: string;
          plan_version: number;
          renewal_of?: string | null;
          revision?: number;
          snapshot: NonNullable<Json>;
          starts_on: string;
          updated_at?: string;
        };
        Update: {
          actor_id?: string;
          cancel_reason?: string | null;
          cancelled_on?: string | null;
          created_at?: string;
          ends_on?: string;
          gym_id?: string;
          id?: string;
          member_id?: string;
          original_ends_on?: string;
          plan_id?: string;
          plan_version?: number;
          renewal_of?: string | null;
          revision?: number;
          snapshot?: NonNullable<Json>;
          starts_on?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_memberships_gym_id_member_id_fkey';
            columns: ['gym_id', 'member_id'];
            isOneToOne: false;
            referencedRelation: 'gym_members';
            referencedColumns: ['gym_id', 'id'];
          },
          {
            foreignKeyName: 'gym_memberships_gym_id_plan_id_plan_version_fkey';
            columns: ['gym_id', 'plan_id', 'plan_version'];
            isOneToOne: false;
            referencedRelation: 'gym_plans';
            referencedColumns: ['gym_id', 'id', 'version'];
          },
        ];
      };
      gym_payments: {
        Row: {
          actor_id: string;
          amount_paise: number;
          created_at: string;
          gym_id: string;
          id: string;
          member_id: string;
          method: string;
          note: string;
          received_at: string;
          reference: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount_paise: number;
          created_at?: string;
          gym_id: string;
          id: string;
          member_id: string;
          method: string;
          note?: string;
          received_at: string;
          reference?: string;
        };
        Update: {
          actor_id?: string;
          amount_paise?: number;
          created_at?: string;
          gym_id?: string;
          id?: string;
          member_id?: string;
          method?: string;
          note?: string;
          received_at?: string;
          reference?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_payments_gym_id_member_id_fkey';
            columns: ['gym_id', 'member_id'];
            isOneToOne: false;
            referencedRelation: 'gym_members';
            referencedColumns: ['gym_id', 'id'];
          },
        ];
      };
      gym_plans: {
        Row: {
          archived: boolean;
          code: string;
          created_at: string;
          duration_unit: string;
          duration_value: number;
          fee_paise: number;
          freeze_days: number;
          gym_id: string;
          id: string;
          name: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          code: string;
          created_at?: string;
          duration_unit: string;
          duration_value: number;
          fee_paise: number;
          freeze_days?: number;
          gym_id: string;
          id: string;
          name: string;
          version: number;
        };
        Update: {
          archived?: boolean;
          code?: string;
          created_at?: string;
          duration_unit?: string;
          duration_value?: number;
          fee_paise?: number;
          freeze_days?: number;
          gym_id?: string;
          id?: string;
          name?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_plans_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_principal_events: {
        Row: {
          actor_id: string;
          amount_paise: number;
          created_at: string;
          event_type: string;
          gym_id: string;
          id: string;
          member_id: string;
          method: string;
          occurred_at: string;
          payment_id: string;
          reason: string;
          reference: string;
          start_paise: number;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount_paise: number;
          created_at?: string;
          event_type: string;
          gym_id: string;
          id: string;
          member_id: string;
          method: string;
          occurred_at: string;
          payment_id: string;
          reason: string;
          reference: string;
          start_paise: number;
        };
        Update: {
          actor_id?: string;
          amount_paise?: number;
          created_at?: string;
          event_type?: string;
          gym_id?: string;
          id?: string;
          member_id?: string;
          method?: string;
          occurred_at?: string;
          payment_id?: string;
          reason?: string;
          reference?: string;
          start_paise?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_principal_events_gym_id_member_id_payment_id_fkey';
            columns: ['gym_id', 'member_id', 'payment_id'];
            isOneToOne: false;
            referencedRelation: 'gym_payments';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_receipt_counters: {
        Row: {
          gym_id: string;
          kind: string;
          last: number;
          year: number;
        };
        ComputedFields: never;
        Insert: {
          gym_id: string;
          kind: string;
          last: number;
          year: number;
        };
        Update: {
          gym_id?: string;
          kind?: string;
          last?: number;
          year?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_receipt_counters_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_receipts: {
        Row: {
          gym_id: string;
          id: string;
          issued_at: string;
          kind: string;
          member_id: string;
          number: string;
          payment_id: string;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          gym_id: string;
          id: string;
          issued_at?: string;
          kind: string;
          member_id: string;
          number: string;
          payment_id: string;
          snapshot: NonNullable<Json>;
        };
        Update: {
          gym_id?: string;
          id?: string;
          issued_at?: string;
          kind?: string;
          member_id?: string;
          number?: string;
          payment_id?: string;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_receipts_gym_id_member_id_payment_id_fkey';
            columns: ['gym_id', 'member_id', 'payment_id'];
            isOneToOne: false;
            referencedRelation: 'gym_payments';
            referencedColumns: ['gym_id', 'member_id', 'id'];
          },
        ];
      };
      gym_requests: {
        Row: {
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          effective_on: string | null;
          gym_id: string;
          id: string;
          member_id: string;
          membership_id: string | null;
          plan_id: string | null;
          plan_version: number | null;
          reason: string;
          renewal_of: string | null;
          requested_by: string;
          result: Json | null;
          revision: number;
          starts_on: string | null;
          status: string;
          type: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          effective_on?: string | null;
          gym_id: string;
          id: string;
          member_id: string;
          membership_id?: string | null;
          plan_id?: string | null;
          plan_version?: number | null;
          reason: string;
          renewal_of?: string | null;
          requested_by: string;
          result?: Json | null;
          revision?: number;
          starts_on?: string | null;
          status?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          effective_on?: string | null;
          gym_id?: string;
          id?: string;
          member_id?: string;
          membership_id?: string | null;
          plan_id?: string | null;
          plan_version?: number | null;
          reason?: string;
          renewal_of?: string | null;
          requested_by?: string;
          result?: Json | null;
          revision?: number;
          starts_on?: string | null;
          status?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_requests_gym_id_member_id_fkey';
            columns: ['gym_id', 'member_id'];
            isOneToOne: false;
            referencedRelation: 'gym_members';
            referencedColumns: ['gym_id', 'id'];
          },
        ];
      };
      gym_roles: {
        Row: {
          created_at: string;
          granted_by: string | null;
          gym_id: string;
          revision: number;
          revoked_at: string | null;
          revoked_by: string | null;
          role: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          gym_id: string;
          revision?: number;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          gym_id?: string;
          revision?: number;
          revoked_at?: string | null;
          revoked_by?: string | null;
          role?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_roles_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_staff_invites: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          gym_id: string;
          id: string;
          invited_by: string;
          revision: number;
          role: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email: string;
          expires_at: string;
          gym_id: string;
          id: string;
          invited_by: string;
          revision?: number;
          role: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          gym_id?: string;
          id?: string;
          invited_by?: string;
          revision?: number;
          role?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_staff_invites_gym_id_fkey';
            columns: ['gym_id'];
            isOneToOne: false;
            referencedRelation: 'gyms';
            referencedColumns: ['id'];
          },
        ];
      };
      gym_visits: {
        Row: {
          actor_id: string;
          eligible: boolean;
          gym_id: string;
          id: string;
          local_date: string;
          member_id: string;
          occurred_at: string;
          reason: string;
          received_at: string;
          source: string;
          verification: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          eligible: boolean;
          gym_id: string;
          id: string;
          local_date: string;
          member_id: string;
          occurred_at: string;
          reason: string;
          received_at?: string;
          source: string;
          verification: string;
        };
        Update: {
          actor_id?: string;
          eligible?: boolean;
          gym_id?: string;
          id?: string;
          local_date?: string;
          member_id?: string;
          occurred_at?: string;
          reason?: string;
          received_at?: string;
          source?: string;
          verification?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'gym_visits_gym_id_member_id_fkey';
            columns: ['gym_id', 'member_id'];
            isOneToOne: false;
            referencedRelation: 'gym_members';
            referencedColumns: ['gym_id', 'id'];
          },
        ];
      };
      gyms: {
        Row: {
          address: string;
          closed_at: string | null;
          code: string;
          contact: string;
          coverage_mode: string;
          created_at: string;
          currency: string;
          id: string;
          member_sequence: number;
          name: string;
          offboarded_at: string | null;
          opening_days: number[];
          revision: number;
          timezone: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string;
          closed_at?: string | null;
          code: string;
          contact?: string;
          coverage_mode?: string;
          created_at?: string;
          currency?: string;
          id: string;
          member_sequence?: number;
          name: string;
          offboarded_at?: string | null;
          opening_days?: number[];
          revision?: number;
          timezone?: string;
          updated_at?: string;
        };
        Update: {
          address?: string;
          closed_at?: string | null;
          code?: string;
          contact?: string;
          coverage_mode?: string;
          created_at?: string;
          currency?: string;
          id?: string;
          member_sequence?: number;
          name?: string;
          offboarded_at?: string | null;
          opening_days?: number[];
          revision?: number;
          timezone?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      meal_items: {
        Row: {
          carbs: number | null;
          category: string;
          confirmed: boolean;
          consumed_at: string;
          copied_from: string | null;
          deleted_at: string | null;
          estimate: boolean;
          fat: number | null;
          fibre: number | null;
          food_id: string | null;
          food_version: number | null;
          id: string;
          kcal: number | null;
          label: string;
          local_date: string;
          micronutrients: NonNullable<Json>;
          owner_id: string;
          portion: Json | null;
          protein: number | null;
          quantity: number;
          recipe_id: string | null;
          recipe_version: number | null;
          revision: number;
          source: string;
          timezone: string;
          unit: string;
        };
        ComputedFields: never;
        Insert: {
          carbs?: number | null;
          category: string;
          confirmed?: boolean;
          consumed_at: string;
          copied_from?: string | null;
          deleted_at?: string | null;
          estimate?: boolean;
          fat?: number | null;
          fibre?: number | null;
          food_id?: string | null;
          food_version?: number | null;
          id: string;
          kcal?: number | null;
          label: string;
          local_date: string;
          micronutrients?: NonNullable<Json>;
          owner_id: string;
          portion?: Json | null;
          protein?: number | null;
          quantity: number;
          recipe_id?: string | null;
          recipe_version?: number | null;
          revision?: number;
          source: string;
          timezone: string;
          unit: string;
        };
        Update: {
          carbs?: number | null;
          category?: string;
          confirmed?: boolean;
          consumed_at?: string;
          copied_from?: string | null;
          deleted_at?: string | null;
          estimate?: boolean;
          fat?: number | null;
          fibre?: number | null;
          food_id?: string | null;
          food_version?: number | null;
          id?: string;
          kcal?: number | null;
          label?: string;
          local_date?: string;
          micronutrients?: NonNullable<Json>;
          owner_id?: string;
          portion?: Json | null;
          protein?: number | null;
          quantity?: number;
          recipe_id?: string | null;
          recipe_version?: number | null;
          revision?: number;
          source?: string;
          timezone?: string;
          unit?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'meal_items_food_id_fkey';
            columns: ['food_id'];
            isOneToOne: false;
            referencedRelation: 'foods';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'meal_items_food_revision';
            columns: ['food_id', 'food_version'];
            isOneToOne: false;
            referencedRelation: 'food_revisions';
            referencedColumns: ['food_id', 'version'];
          },
          {
            foreignKeyName: 'meal_items_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'meal_items_recipe_revision';
            columns: ['recipe_id', 'recipe_version'];
            isOneToOne: false;
            referencedRelation: 'recipe_revisions';
            referencedColumns: ['recipe_id', 'version'];
          },
        ];
      };
      mutation_outcomes: {
        Row: {
          created_at: string;
          entity_id: string;
          id: string;
          kind: string;
          owner_id: string;
          request_hash: string;
          result: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entity_id: string;
          id: string;
          kind: string;
          owner_id: string;
          request_hash?: string;
          result: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          entity_id?: string;
          id?: string;
          kind?: string;
          owner_id?: string;
          request_hash?: string;
          result?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'mutation_outcomes_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      notice_versions: {
        Row: {
          notice: string;
          published_at: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          notice: string;
          published_at?: string;
          version: string;
        };
        Update: {
          notice?: string;
          published_at?: string;
          version?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          created_at: string;
          dedupe_key: string;
          destination: string;
          id: string;
          kind: string;
          owner_id: string;
          params: NonNullable<Json>;
          read_at: string | null;
          revision: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dedupe_key: string;
          destination: string;
          id?: string;
          kind: string;
          owner_id: string;
          params?: NonNullable<Json>;
          read_at?: string | null;
          revision?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          dedupe_key?: string;
          destination?: string;
          id?: string;
          kind?: string;
          owner_id?: string;
          params?: NonNullable<Json>;
          read_at?: string | null;
          revision?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      nutrition_targets: {
        Row: {
          carbs: number | null;
          effective_date: string;
          fat: number | null;
          fibre: number | null;
          id: string;
          kcal: number | null;
          method: string;
          owner_id: string;
          protein: number | null;
          revision: number;
        };
        ComputedFields: never;
        Insert: {
          carbs?: number | null;
          effective_date: string;
          fat?: number | null;
          fibre?: number | null;
          id: string;
          kcal?: number | null;
          method?: string;
          owner_id: string;
          protein?: number | null;
          revision?: number;
        };
        Update: {
          carbs?: number | null;
          effective_date?: string;
          fat?: number | null;
          fibre?: number | null;
          id?: string;
          kcal?: number | null;
          method?: string;
          owner_id?: string;
          protein?: number | null;
          revision?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'nutrition_targets_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      performed_sets: {
        Row: {
          deleted_at: string | null;
          distance_metres: number | null;
          duration_seconds: number | null;
          e1rm_formula: string;
          id: string;
          instance_id: string;
          load_kg: number | null;
          mutation_id: string;
          notes: string;
          owner_id: string;
          performed_at: string;
          reps: number | null;
          revision: number;
          rir: number | null;
          rpe: number | null;
          session_id: string;
          set_type: string;
        };
        ComputedFields: never;
        Insert: {
          deleted_at?: string | null;
          distance_metres?: number | null;
          duration_seconds?: number | null;
          e1rm_formula?: string;
          id: string;
          instance_id: string;
          load_kg?: number | null;
          mutation_id: string;
          notes?: string;
          owner_id: string;
          performed_at: string;
          reps?: number | null;
          revision?: number;
          rir?: number | null;
          rpe?: number | null;
          session_id: string;
          set_type: string;
        };
        Update: {
          deleted_at?: string | null;
          distance_metres?: number | null;
          duration_seconds?: number | null;
          e1rm_formula?: string;
          id?: string;
          instance_id?: string;
          load_kg?: number | null;
          mutation_id?: string;
          notes?: string;
          owner_id?: string;
          performed_at?: string;
          reps?: number | null;
          revision?: number;
          rir?: number | null;
          rpe?: number | null;
          session_id?: string;
          set_type?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'performed_sets_owner_id_session_id_fkey';
            columns: ['owner_id', 'session_id'];
            isOneToOne: false;
            referencedRelation: 'workout_sessions';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      profiles: {
        Row: {
          accepted_at: string;
          created_at: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit: string;
          locale: string;
          onboarding_complete: boolean;
          preferences: NonNullable<Json>;
          privacy_version: string;
          setup_answers: NonNullable<Json>;
          setup_step: string;
          status: string;
          terms_version: string;
          timezone: string;
          updated_at: string;
          weekly_goal: number;
          weight_unit: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          created_at?: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit?: string;
          locale?: string;
          onboarding_complete?: boolean;
          preferences?: NonNullable<Json>;
          privacy_version: string;
          setup_answers?: NonNullable<Json>;
          setup_step?: string;
          status?: string;
          terms_version: string;
          timezone?: string;
          updated_at?: string;
          weekly_goal?: number;
          weight_unit?: string;
        };
        Update: {
          accepted_at?: string;
          created_at?: string;
          date_of_birth?: string;
          display_name?: string;
          id?: string;
          length_unit?: string;
          locale?: string;
          onboarding_complete?: boolean;
          preferences?: NonNullable<Json>;
          privacy_version?: string;
          setup_answers?: NonNullable<Json>;
          setup_step?: string;
          status?: string;
          terms_version?: string;
          timezone?: string;
          updated_at?: string;
          weekly_goal?: number;
          weight_unit?: string;
        };
        Relationships: [];
      };
      programme_revisions: {
        Row: {
          created_at: string;
          id: string;
          owner_id: string;
          programme_id: string;
          snapshot: NonNullable<Json>;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          owner_id: string;
          programme_id: string;
          snapshot: NonNullable<Json>;
          version: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          owner_id?: string;
          programme_id?: string;
          snapshot?: NonNullable<Json>;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'programme_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'programme_revisions_owner_id_programme_id_fkey';
            columns: ['owner_id', 'programme_id'];
            isOneToOne: false;
            referencedRelation: 'programmes';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      programme_schedules: {
        Row: {
          effective_date: string;
          owner_id: string;
          programme_id: string;
          programme_version: number;
          revision: number;
          timezone: string;
        };
        ComputedFields: never;
        Insert: {
          effective_date: string;
          owner_id: string;
          programme_id: string;
          programme_version: number;
          revision?: number;
          timezone: string;
        };
        Update: {
          effective_date?: string;
          owner_id?: string;
          programme_id?: string;
          programme_version?: number;
          revision?: number;
          timezone?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'programme_schedules_owner_id_programme_id_fkey';
            columns: ['owner_id', 'programme_id'];
            isOneToOne: false;
            referencedRelation: 'programmes';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      programmes: {
        Row: {
          archived: boolean;
          created_at: string;
          current: boolean;
          days: NonNullable<Json>;
          description: string;
          id: string;
          name: string;
          owner_id: string;
          updated_at: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          created_at?: string;
          current?: boolean;
          days?: NonNullable<Json>;
          description?: string;
          id: string;
          name: string;
          owner_id: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          current?: boolean;
          days?: NonNullable<Json>;
          description?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'programmes_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      progress_photos: {
        Row: {
          asset_id: string;
          caption: string;
          created_at: string;
          deleted_at: string | null;
          id: string;
          label: string;
          owner_id: string;
          revision: number;
          taken_on: string;
          thumbnail_asset_id: string | null;
          updated_at: string;
          view: string;
        };
        ComputedFields: never;
        Insert: {
          asset_id: string;
          caption?: string;
          created_at?: string;
          deleted_at?: string | null;
          id: string;
          label?: string;
          owner_id: string;
          revision?: number;
          taken_on: string;
          thumbnail_asset_id?: string | null;
          updated_at?: string;
          view: string;
        };
        Update: {
          asset_id?: string;
          caption?: string;
          created_at?: string;
          deleted_at?: string | null;
          id?: string;
          label?: string;
          owner_id?: string;
          revision?: number;
          taken_on?: string;
          thumbnail_asset_id?: string | null;
          updated_at?: string;
          view?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'progress_photos_asset_id_fkey';
            columns: ['asset_id'];
            isOneToOne: true;
            referencedRelation: 'assets';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'progress_photos_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'progress_photos_thumbnail_asset_id_fkey';
            columns: ['thumbnail_asset_id'];
            isOneToOne: true;
            referencedRelation: 'assets';
            referencedColumns: ['id'];
          },
        ];
      };
      recipe_revisions: {
        Row: {
          created_at: string;
          owner_id: string;
          recipe_id: string;
          snapshot: NonNullable<Json>;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          owner_id: string;
          recipe_id: string;
          snapshot: NonNullable<Json>;
          version: number;
        };
        Update: {
          created_at?: string;
          owner_id?: string;
          recipe_id?: string;
          snapshot?: NonNullable<Json>;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'recipe_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'recipe_revisions_recipe_id_fkey';
            columns: ['recipe_id'];
            isOneToOne: false;
            referencedRelation: 'recipes';
            referencedColumns: ['id'];
          },
        ];
      };
      recipes: {
        Row: {
          archived: boolean;
          cooked_yield: Json | null;
          created_at: string;
          id: string;
          incomplete: boolean;
          ingredients: NonNullable<Json>;
          name: string;
          notes: string;
          nutrients: NonNullable<Json>;
          owner_id: string;
          updated_at: string;
          version: number;
          yield_servings: number;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          cooked_yield?: Json | null;
          created_at?: string;
          id: string;
          incomplete: boolean;
          ingredients: NonNullable<Json>;
          name: string;
          notes?: string;
          nutrients: NonNullable<Json>;
          owner_id: string;
          updated_at?: string;
          version?: number;
          yield_servings: number;
        };
        Update: {
          archived?: boolean;
          cooked_yield?: Json | null;
          created_at?: string;
          id?: string;
          incomplete?: boolean;
          ingredients?: NonNullable<Json>;
          name?: string;
          notes?: string;
          nutrients?: NonNullable<Json>;
          owner_id?: string;
          updated_at?: string;
          version?: number;
          yield_servings?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'recipes_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      schedule_occurrences: {
        Row: {
          day_id: string;
          id: string;
          local_date: string;
          original_date: string | null;
          owner_id: string;
          programme_id: string;
          revision: number;
          session_id: string | null;
          status: string;
          timezone: string;
        };
        ComputedFields: never;
        Insert: {
          day_id: string;
          id: string;
          local_date: string;
          original_date?: string | null;
          owner_id: string;
          programme_id: string;
          revision?: number;
          session_id?: string | null;
          status?: string;
          timezone: string;
        };
        Update: {
          day_id?: string;
          id?: string;
          local_date?: string;
          original_date?: string | null;
          owner_id?: string;
          programme_id?: string;
          revision?: number;
          session_id?: string | null;
          status?: string;
          timezone?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'schedule_occurrences_owner_id_programme_id_fkey';
            columns: ['owner_id', 'programme_id'];
            isOneToOne: false;
            referencedRelation: 'programmes';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'schedule_occurrences_owner_id_session_id_fkey';
            columns: ['owner_id', 'session_id'];
            isOneToOne: false;
            referencedRelation: 'workout_sessions';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      workout_revisions: {
        Row: {
          created_at: string;
          id: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          session_id: string;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          operation_id: string;
          owner_id: string;
          revision: number;
          session_id: string;
          snapshot: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          id?: string;
          operation_id?: string;
          owner_id?: string;
          revision?: number;
          session_id?: string;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'workout_revisions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'workout_revisions_owner_id_session_id_fkey';
            columns: ['owner_id', 'session_id'];
            isOneToOne: false;
            referencedRelation: 'workout_sessions';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
      workout_sessions: {
        Row: {
          day_id: string | null;
          deleted_at: string | null;
          ended_at: string | null;
          id: string;
          instances: NonNullable<Json>;
          local_date: string;
          name: string;
          notes: string;
          occurrence_id: string | null;
          owner_id: string;
          pauses: NonNullable<Json>;
          programme_id: string | null;
          revision: number;
          started_at: string;
          status: string;
          timezone: string;
        };
        ComputedFields: never;
        Insert: {
          day_id?: string | null;
          deleted_at?: string | null;
          ended_at?: string | null;
          id: string;
          instances: NonNullable<Json>;
          local_date: string;
          name: string;
          notes?: string;
          occurrence_id?: string | null;
          owner_id: string;
          pauses?: NonNullable<Json>;
          programme_id?: string | null;
          revision?: number;
          started_at: string;
          status: string;
          timezone: string;
        };
        Update: {
          day_id?: string | null;
          deleted_at?: string | null;
          ended_at?: string | null;
          id?: string;
          instances?: NonNullable<Json>;
          local_date?: string;
          name?: string;
          notes?: string;
          occurrence_id?: string | null;
          owner_id?: string;
          pauses?: NonNullable<Json>;
          programme_id?: string | null;
          revision?: number;
          started_at?: string;
          status?: string;
          timezone?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'workout_sessions_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'workout_sessions_owner_id_occurrence_id_fkey';
            columns: ['owner_id', 'occurrence_id'];
            isOneToOne: false;
            referencedRelation: 'schedule_occurrences';
            referencedColumns: ['owner_id', 'id'];
          },
          {
            foreignKeyName: 'workout_sessions_owner_id_programme_id_fkey';
            columns: ['owner_id', 'programme_id'];
            isOneToOne: false;
            referencedRelation: 'programmes';
            referencedColumns: ['owner_id', 'id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      account_deletion_preview_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      account_deletion_request_v1: {
        Args: { p_confirmed: boolean; p_operation_id: string; p_source?: string };
        Returns: Json;
      };
      account_deletion_status_v1: { Args: { p_request: string }; Returns: Json };
      account_erasure_auth_v1: { Args: { p_job: string; p_worker: string }; Returns: Json };
      account_erasure_failed_v1: {
        Args: { p_error_code: string; p_job: string; p_retry_seconds?: number; p_worker: string };
        Returns: Json;
      };
      account_erasure_next_v1: { Args: { p_job: string; p_worker: string }; Returns: Json };
      account_erasure_objects_cleared_v1: {
        Args: { p_job: string; p_worker: string };
        Returns: Json;
      };
      account_erasure_purge_v1: { Args: { p_job: string; p_worker: string }; Returns: Json };
      account_erasure_status_v1: { Args: { p_user: string }; Returns: Json };
      account_erasure_tombstoned_v1: {
        Args: { p_job: string; p_receipt: string; p_worker: string };
        Returns: Json;
      };
      account_export_file_v1: { Args: { p_export: string; p_file: string }; Returns: Json };
      account_export_get_v1: { Args: { p_export: string }; Returns: Json };
      account_export_request_v1: { Args: { p_operation_id: string }; Returns: Json };
      account_export_run_v1: { Args: { p_job: string; p_worker: string }; Returns: Json };
      account_exports_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      account_job_claim_v1: {
        Args: { p_kinds: string[]; p_lease_seconds?: number; p_limit?: number; p_worker: string };
        Returns: Json;
      };
      account_job_defer_v1: {
        Args: { p_after: string; p_job: string; p_worker: string };
        Returns: Json;
      };
      account_job_failed_v1: {
        Args: { p_error_code: string; p_job: string; p_retry_seconds?: number; p_worker: string };
        Returns: Json;
      };
      account_lifecycle_overdue_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      account_password_set_v1: { Args: Record<PropertyKey, never>; Returns: boolean };
      account_status_v1: { Args: Record<PropertyKey, never>; Returns: string };
      ai_analyses_v1: { Args: { p_limit?: number }; Returns: Json };
      ai_analysis_v1: { Args: { p_id: string }; Returns: Json };
      ai_cancel_v1: { Args: { p_id: string }; Returns: Json };
      ai_confirm_v1: { Args: { p_command: Json }; Returns: Json };
      ai_consent_set_v1: { Args: { p_decision: string }; Returns: Json };
      ai_delete_v1: { Args: { p_id: string }; Returns: Json };
      ai_dismiss_v1: { Args: { p_id: string }; Returns: Json };
      ai_dispatch_v1: {
        Args: { p_dispatch: string; p_micros: number; p_model: string };
        Returns: Json;
      };
      ai_finish_v1: { Args: { p_dispatch: string; p_report: Json }; Returns: Json };
      ai_food_status_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      ai_image_purged_v1: { Args: { p_asset_id: string }; Returns: Json };
      ai_images_expired_v1: { Args: { p_limit?: number }; Returns: Json };
      ai_job_claim_v1: {
        Args: { p_lease_seconds?: number; p_limit?: number; p_worker: string };
        Returns: Json;
      };
      ai_retry_v1: {
        Args: { p_id: string; p_new_id: string; p_operation_id: string };
        Returns: Json;
      };
      ai_spend_cap_set_v1: {
        Args: { p_daily_micros: number; p_monthly_micros: number };
        Returns: Json;
      };
      ai_spend_release_v1: { Args: { p_dispatch: string }; Returns: Json };
      ai_spend_reserve_v1: {
        Args: { p_dispatch: string; p_kind: string; p_micros: number; p_model: string };
        Returns: Json;
      };
      ai_spend_settle_v1: {
        Args: {
          p_dispatch: string;
          p_input_tokens: number;
          p_micros: number;
          p_output_tokens: number;
          p_request: string;
        };
        Returns: Json;
      };
      ai_spend_summary_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      ai_submit_v1: { Args: { p_request: Json }; Returns: Json };
      analytics_record_v1: {
        Args: { p_event: string; p_operation_id: string; p_user: string };
        Returns: boolean;
      };
      apply_operation_v1: { Args: { p_operation: Json }; Returns: Json };
      asset_purge_target_v1: { Args: { p_asset_id: string }; Returns: Json };
      asset_purged_v1: { Args: { p_asset_id: string }; Returns: Json };
      begin_identity_link_v1: { Args: { p_provider: string; p_subject: string }; Returns: string };
      body_trend_v1: { Args: { p_date?: string; p_metric?: string }; Returns: Json };
      complete_onboarding: {
        Args: {
          p_dob: string;
          p_locale: string;
          p_name: string;
          p_privacy: string;
          p_terms: string;
          p_timezone: string;
        };
        Returns: {
          accepted_at: string;
          created_at: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit: string;
          locale: string;
          onboarding_complete: boolean;
          preferences: NonNullable<Json>;
          privacy_version: string;
          setup_answers: NonNullable<Json>;
          setup_step: string;
          status: string;
          terms_version: string;
          timezone: string;
          updated_at: string;
          weekly_goal: number;
          weight_unit: string;
        };
        SetofOptions: {
          from: '*';
          to: 'profiles';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_onboarding_v1: {
        Args: {
          p_dob: string;
          p_locale: string;
          p_name: string;
          p_privacy: string;
          p_terms: string;
          p_timezone: string;
        };
        Returns: {
          accepted_at: string;
          created_at: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit: string;
          locale: string;
          onboarding_complete: boolean;
          preferences: NonNullable<Json>;
          privacy_version: string;
          setup_answers: NonNullable<Json>;
          setup_step: string;
          status: string;
          terms_version: string;
          timezone: string;
          updated_at: string;
          weekly_goal: number;
          weight_unit: string;
        };
        SetofOptions: {
          from: '*';
          to: 'profiles';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      copy_preview_v1: {
        Args: {
          p_destination_category?: string;
          p_destination_date?: string;
          p_source_category?: string;
          p_source_date: string;
          p_timezone?: string;
        };
        Returns: Json;
      };
      diary_summary_v1: { Args: { p_from: string; p_to: string }; Returns: Json };
      feature_flag_set_v1: {
        Args: { p_by: string; p_enabled: boolean; p_flag: string; p_reason: string };
        Returns: Json;
      };
      feature_flags_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      finalize_upload_v1: { Args: { p_asset_id: string }; Returns: Json };
      freeze_command_v1: { Args: { p_command: Json }; Returns: Json };
      freeze_preview_v1: { Args: { p_command: Json }; Returns: Json };
      goal_progress_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      gym_account_v1: { Args: { p_gym: string; p_member: string }; Returns: Json };
      gym_admin_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_alert_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_alert_precision_v1: {
        Args: { p_from?: string; p_gym: string; p_to?: string };
        Returns: Json;
      };
      gym_alert_sweep_v1: { Args: { p_gym?: string; p_now?: string }; Returns: Json };
      gym_calls_v1: { Args: { p_gym: string }; Returns: Json };
      gym_challenge_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_challenge_member_v1: { Args: { p_command: Json }; Returns: Json };
      gym_challenge_standings_v1: { Args: { p_challenge: string; p_gym: string }; Returns: Json };
      gym_challenges_v1: { Args: { p_gym: string }; Returns: Json };
      gym_checkin_v1: { Args: { p_command: Json }; Returns: Json };
      gym_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_coverage_v1: { Args: { p_days?: number; p_gym: string }; Returns: Json };
      gym_dashboard_v1: { Args: { p_gym: string }; Returns: Json };
      gym_export_file_v1: {
        Args: { p_export: string; p_file: string; p_gym: string };
        Returns: Json;
      };
      gym_export_get_v1: { Args: { p_export: string; p_gym: string }; Returns: Json };
      gym_export_list_v1: { Args: { p_gym: string }; Returns: Json };
      gym_exports_purge_v1: { Args: Record<PropertyKey, never>; Returns: number };
      gym_import_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_import_get_v1: { Args: { p_batch: string; p_gym: string }; Returns: Json };
      gym_invite_claim_v1: { Args: { p_notice: string; p_token: string }; Returns: Json };
      gym_invite_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_invite_lookup_v1: { Args: { p_token: string }; Returns: Json };
      gym_invite_preview_staff_v1: { Args: { p_gym: string; p_member: string }; Returns: Json };
      gym_invites_v1: { Args: { p_gym: string; p_member?: string }; Returns: Json };
      gym_job_enqueue_v1: { Args: { p_command: Json }; Returns: Json };
      gym_job_get_v1: { Args: { p_gym: string; p_job: string }; Returns: Json };
      gym_jobs_v1: { Args: { p_gym: string; p_limit?: number }; Returns: Json };
      gym_join_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_join_request_v1: {
        Args: { p_notice: string; p_share_email: boolean; p_token: string };
        Returns: Json;
      };
      gym_join_requests_v1: { Args: { p_gym: string }; Returns: Json };
      gym_join_status_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      gym_join_withdraw_v1: { Args: { p_request: string }; Returns: Json };
      gym_lifecycle_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_messages_v1: { Args: { p_gym: string; p_limit?: number }; Returns: Json };
      gym_my_invites_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      gym_my_referrals_v1: { Args: { p_gym: string }; Returns: Json };
      gym_my_streak_v1: { Args: { p_gym: string }; Returns: Json };
      gym_my_visits_v1: { Args: { p_gym: string; p_limit?: number }; Returns: Json };
      gym_offboard_preview_v1: { Args: { p_gym: string }; Returns: Json };
      gym_offer_accept_v1: { Args: { p_offer: string }; Returns: Json };
      gym_offer_decline_v1: { Args: { p_offer: string }; Returns: Json };
      gym_offer_preview_staff_v1: {
        Args: { p_gym: string; p_member: string; p_template: string; p_version: number };
        Returns: Json;
      };
      gym_offers_v1: {
        Args: { p_gym: string; p_member?: string; p_status?: string };
        Returns: Json;
      };
      gym_poster_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_poster_v1: { Args: { p_gym: string }; Returns: Json };
      gym_programme_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_programme_template_v1: {
        Args: { p_gym: string; p_template: string; p_version?: number };
        Returns: Json;
      };
      gym_programme_templates_v1: { Args: { p_archived?: string; p_gym: string }; Returns: Json };
      gym_referral_command_v1: { Args: { p_command: Json }; Returns: Json };
      gym_referrals_v1: { Args: { p_gym: string }; Returns: Json };
      gym_register_v1: { Args: { p_gym: string; p_query?: Json }; Returns: Json };
      gym_renewal_reminders_v1: { Args: { p_gym: string; p_member?: string }; Returns: Json };
      gym_renewal_sweep_v1: { Args: { p_gym?: string; p_now?: string }; Returns: Json };
      gym_request_preview_v1: { Args: { p_gym: string; p_request: string }; Returns: Json };
      gym_retention_run_v1: { Args: { p_gym: string }; Returns: Json };
      gym_retention_sweep_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      gym_staff_claim_v1: { Args: { p_invite: string }; Returns: Json };
      gym_staff_list_v1: { Args: { p_gym: string }; Returns: Json };
      gym_unlink_v1: { Args: { p_gym: string }; Returns: Json };
      gym_utility_set_v1: { Args: { p_enabled: boolean; p_gym: string }; Returns: Json };
      gym_visit_import_preview_v1: {
        Args: { p_device: string; p_gym: string; p_rows: Json };
        Returns: Json;
      };
      gym_visits_v1: {
        Args: {
          p_from?: string;
          p_gym: string;
          p_limit?: number;
          p_member?: string;
          p_status?: string;
          p_to?: string;
        };
        Returns: Json;
      };
      gym_workspaces_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      image_access_v1: { Args: { p_asset_id: string; p_purpose: string }; Returns: Json };
      image_content_checked_v1: { Args: { p_asset_id: string; p_ok: boolean }; Returns: Json };
      image_usage_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      import_history_v1: { Args: { p_apply: boolean; p_import: Json }; Returns: Json };
      job_claim_v1: {
        Args: { p_lease_seconds?: number; p_limit?: number; p_worker: string };
        Returns: Json;
      };
      job_complete_v1: {
        Args: { p_job: string; p_result?: Json; p_worker: string };
        Returns: Json;
      };
      job_fail_v1: {
        Args: {
          p_error_code: string;
          p_job: string;
          p_retry_seconds?: number;
          p_terminal?: boolean;
          p_worker: string;
        };
        Returns: Json;
      };
      list_favourites_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      list_programmes_v1: { Args: { p_archived?: string }; Returns: Json };
      member_message_send_v1: {
        Args: { p_body: string; p_email: string; p_operation_id: string; p_title: string };
        Returns: Json;
      };
      member_message_status_v1: { Args: { p_notice: string }; Returns: Json };
      message_claim_v1: { Args: { p_limit?: number; p_worker: string }; Returns: Json };
      message_dispatch_test_v1: {
        Args: { p_limit?: number; p_scenario?: string; p_worker: string };
        Returns: Json;
      };
      message_enqueue_v1: {
        Args: {
          p_gym: string;
          p_language: string;
          p_logical_key: string;
          p_member: string;
          p_purpose: string;
          p_variables: Json;
        };
        Returns: Json;
      };
      message_reconcile_test_v1: {
        Args: { p_id: string; p_min_age_seconds?: number };
        Returns: Json;
      };
      message_reconcile_v1: {
        Args: { p_id: string; p_lookup: Json; p_min_age_seconds?: number };
        Returns: Json;
      };
      message_report_v1: {
        Args: { p_dispatch: string; p_id: string; p_outcome: Json };
        Returns: Json;
      };
      message_status_event_v1: {
        Args: {
          p_dispatch: string;
          p_event_id: string;
          p_event_time?: string;
          p_provider: string;
          p_status: string;
        };
        Returns: Json;
      };
      message_test_provider_send_v1: {
        Args: { p_body: string; p_dispatch: string; p_scenario: string; p_to: string };
        Returns: Json;
      };
      my_gym_card_v1: { Args: { p_gym: string }; Returns: Json };
      my_gym_offer_v1: { Args: { p_offer: string }; Returns: Json };
      my_gym_offers_v1: { Args: { p_gym?: string }; Returns: Json };
      my_programme_sources_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      my_sessions_v1: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          current: boolean;
          id: string;
          refreshed_at: string;
          user_agent: string;
        }[];
      };
      notification_mark_v1: { Args: { p_id: string; p_read: boolean }; Returns: Json };
      notifications_mark_all_read_v1: { Args: Record<PropertyKey, never>; Returns: number };
      notifications_v1: { Args: { p_before?: string; p_limit?: number }; Returns: Json };
      occurrence_options_v1: { Args: { p_at?: string }; Returns: Json };
      ops_heartbeat_v1: { Args: { p_name: string }; Returns: Json };
      ops_signals_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      personal_entity_gaps_v1: {
        Args: Record<PropertyKey, never>;
        Returns: {
          relation: string;
          why: string;
        }[];
      };
      previous_session_v1: {
        Args: {
          p_before: string;
          p_day_id?: string;
          p_exclude_session?: string;
          p_exercise_id?: string;
          p_muscle?: string;
        };
        Returns: Json;
      };
      pro_grant_v1: {
        Args: { p_expires_at: string; p_operator: string; p_reason: string; p_user: string };
        Returns: Json;
      };
      pro_revoke_v1: {
        Args: { p_operator: string; p_reason: string; p_user: string };
        Returns: Json;
      };
      pro_status_v1: { Args: Record<PropertyKey, never>; Returns: Json };
      push_claim_v1: { Args: { p_limit?: number }; Returns: Json };
      push_device_register_v1: { Args: { p_platform: string; p_token: string }; Returns: boolean };
      push_device_unregister_v1: { Args: Record<PropertyKey, never>; Returns: boolean };
      push_receipts_claim_v1: { Args: { p_limit?: number }; Returns: Json };
      push_report_v1: {
        Args: { p_claim: string; p_delivery: string; p_outcome: Json };
        Returns: Json;
      };
      recent_items_v1: { Args: { p_limit?: number }; Returns: Json };
      refresh_schedules_v1: { Args: Record<PropertyKey, never>; Returns: undefined };
      reschedule_occurrence_v1: {
        Args: { p_date: string; p_id: string; p_revision: number };
        Returns: Json;
      };
      revoke_session_v1: { Args: { p_session: string }; Returns: boolean };
      save_setup_step_v1: {
        Args: { p_answers: Json; p_step: string };
        Returns: {
          accepted_at: string;
          created_at: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit: string;
          locale: string;
          onboarding_complete: boolean;
          preferences: NonNullable<Json>;
          privacy_version: string;
          setup_answers: NonNullable<Json>;
          setup_step: string;
          status: string;
          terms_version: string;
          timezone: string;
          updated_at: string;
          weekly_goal: number;
          weight_unit: string;
        };
        SetofOptions: {
          from: '*';
          to: 'profiles';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      schedule_programme_v1: {
        Args: { p_effective: string; p_id: string; p_timezone: string; p_version: number };
        Returns: undefined;
      };
      schedule_v1: { Args: { p_from: string; p_to: string }; Returns: Json };
      search_catalogue_v1: { Args: { p_limit?: number; p_query?: string }; Returns: Json };
      search_exercises_v1: {
        Args: {
          p_archived?: string;
          p_equipment?: string;
          p_limit?: number;
          p_muscle?: string;
          p_query?: string;
          p_scope?: string;
        };
        Returns: Json;
      };
      search_foods_v1: {
        Args: {
          p_archived?: string;
          p_kind?: string;
          p_limit?: number;
          p_query?: string;
          p_scope?: string;
        };
        Returns: Json;
      };
      store_apply_v1: {
        Args: { p_event_id?: string; p_purchase: Json; p_user?: string };
        Returns: Json;
      };
      target_preview_v1: { Args: { p_effective: string }; Returns: Json };
      training_records_v1: { Args: { p_exercise_id?: string }; Returns: Json };
      training_summary_v1: { Args: { p_from: string; p_to: string }; Returns: Json };
      update_preferences_v1: {
        Args: { p: Json };
        Returns: {
          accepted_at: string;
          created_at: string;
          date_of_birth: string;
          display_name: string;
          id: string;
          length_unit: string;
          locale: string;
          onboarding_complete: boolean;
          preferences: NonNullable<Json>;
          privacy_version: string;
          setup_answers: NonNullable<Json>;
          setup_step: string;
          status: string;
          terms_version: string;
          timezone: string;
          updated_at: string;
          weekly_goal: number;
          weight_unit: string;
        };
        SetofOptions: {
          from: '*';
          to: 'profiles';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      upload_intent_v1: {
        Args: {
          p_bytes: number;
          p_content_type: string;
          p_operation_id: string;
          p_purpose?: string;
          p_variant?: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema['Tables']
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema['Enums']
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema['CompositeTypes']
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
