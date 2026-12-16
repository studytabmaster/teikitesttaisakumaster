export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      app_state: {
        Row: {
          key: string
          last_run_at: string
        }
        ComputedFields: never
        Insert: {
          key: string
          last_run_at?: string
        }
        Update: {
          key?: string
          last_run_at?: string
        }
        Relationships: []
      }
      banned_ips: {
        Row: {
          created_at: string
          created_by: string | null
          ip: string
          reason: string
          until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ip: string
          reason?: string
          until?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ip?: string
          reason?: string
          until?: string | null
        }
        Relationships: []
      }
      blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
          id?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      call_signals: {
        Row: {
          created_at: string
          from_user: string
          id: string
          kind: string
          payload: Json | null
          to_user: string
          video: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_user: string
          id?: string
          kind: string
          payload?: Json | null
          to_user: string
          video?: boolean
        }
        Update: {
          created_at?: string
          from_user?: string
          id?: string
          kind?: string
          payload?: Json | null
          to_user?: string
          video?: boolean
        }
        Relationships: []
      }
      friend_requests: {
        Row: {
          created_at: string
          id: string
          receiver_id: string
          sender_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          receiver_id: string
          sender_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          receiver_id?: string
          sender_id?: string
          status?: string
        }
        Relationships: []
      }
      friendships: {
        Row: {
          created_at: string
          friend_id: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          friend_id: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      group_join_requests: {
        Row: {
          created_at: string
          group_id: string
          id: string
          message: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          message?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          message?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_join_requests_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_join_secrets: {
        Row: {
          group_id: string
          passphrase_hash: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          passphrase_hash: string
          updated_at?: string
        }
        Update: {
          group_id?: string
          passphrase_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_join_secrets_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: true
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_members: {
        Row: {
          created_at: string
          group_id: string
          id: string
          room_role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          room_role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          room_role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      group_message_reactions: {
        Row: {
          created_at: string
          emoji: string
          group_id: string
          id: string
          message_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji?: string
          group_id: string
          id?: string
          message_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          group_id?: string
          id?: string
          message_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_message_reactions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_message_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_messages: {
        Row: {
          content: string
          created_at: string
          group_id: string
          id: string
          image_url: string | null
          media_type: string
          poll_anonymous: boolean
          poll_options: Json | null
          reply_to_id: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          group_id: string
          id?: string
          image_url?: string | null
          media_type?: string
          poll_anonymous?: boolean
          poll_options?: Json | null
          reply_to_id?: string | null
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          group_id?: string
          id?: string
          image_url?: string | null
          media_type?: string
          poll_anonymous?: boolean
          poll_options?: Json | null
          reply_to_id?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      group_poll_votes: {
        Row: {
          created_at: string
          group_id: string
          id: string
          message_id: string
          option_index: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          message_id: string
          option_index: number
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          message_id?: string
          option_index?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_poll_votes_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_poll_votes_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_poll_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_reads: {
        Row: {
          created_at: string
          group_id: string
          id: string
          last_read_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          last_read_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          last_read_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_reads_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          avatar_url: string | null
          created_at: string
          description: string
          has_join_passphrase: boolean
          id: string
          is_adult: boolean
          is_open: boolean
          last_activity_at: string
          name: string
          owner_id: string
          pinned_message_id: string | null
          requires_approval: boolean
          slow_mode_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          description?: string
          has_join_passphrase?: boolean
          id?: string
          is_adult?: boolean
          is_open?: boolean
          last_activity_at?: string
          name?: string
          owner_id: string
          pinned_message_id?: string | null
          requires_approval?: boolean
          slow_mode_seconds?: number
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          description?: string
          has_join_passphrase?: boolean
          id?: string
          is_adult?: boolean
          is_open?: boolean
          last_activity_at?: string
          name?: string
          owner_id?: string
          pinned_message_id?: string | null
          requires_approval?: boolean
          slow_mode_seconds?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_pinned_message_id_fkey"
            columns: ["pinned_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      invitations: {
        Row: {
          created_at: string
          id: string
          invited_id: string
          inviter_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invited_id: string
          inviter_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_id?: string
          inviter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitations_invited_id_fkey"
            columns: ["invited_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitations_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          image_url: string | null
          media_type: string
          read_at: string | null
          receiver_id: string
          reply_to_id: string | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          image_url?: string | null
          media_type?: string
          read_at?: string | null
          receiver_id: string
          reply_to_id?: string | null
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          image_url?: string | null
          media_type?: string
          read_at?: string | null
          receiver_id?: string
          reply_to_id?: string | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          adult_verified_at: string | null
          avatar_key: string | null
          avatar_url: string | null
          birth_date: string | null
          created_at: string
          display_name: string
          friend_code: string
          id: string
          last_seen_at: string | null
          status_message: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          adult_verified_at?: string | null
          avatar_key?: never
          avatar_url?: string | null
          birth_date?: string | null
          created_at?: string
          display_name?: string
          friend_code: string
          id: string
          last_seen_at?: string | null
          status_message?: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          adult_verified_at?: string | null
          avatar_key?: never
          avatar_url?: string | null
          birth_date?: string | null
          created_at?: string
          display_name?: string
          friend_code?: string
          id?: string
          last_seen_at?: string | null
          status_message?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          failed_attempts: number
          locked_until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          failed_attempts?: number
          locked_until?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          failed_attempts?: number
          locked_until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      reports: {
        Row: {
          context: string
          created_at: string
          detail: string
          group_id: string | null
          id: string
          reason: string
          reported_code: string | null
          reported_id: string
          reporter_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          context?: string
          created_at?: string
          detail?: string
          group_id?: string | null
          id?: string
          reason: string
          reported_code?: string | null
          reported_id: string
          reporter_id: string
          status?: string
        }
        Update: {
          context?: string
          created_at?: string
          detail?: string
          group_id?: string | null
          id?: string
          reason?: string
          reported_code?: string | null
          reported_id?: string
          reporter_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
        ]
      }
      role_passcodes: {
        Row: {
          code_hash: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          label: string
          last_used_at: string | null
          max_uses: number
          revoked: boolean
          role: Database["public"]["Enums"]["app_role"]
          used_count: number
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          label?: string
          last_used_at?: string | null
          max_uses?: number
          revoked?: boolean
          role: Database["public"]["Enums"]["app_role"]
          used_count?: number
        }
        Update: {
          code_hash?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          label?: string
          last_used_at?: string | null
          max_uses?: number
          revoked?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          used_count?: number
        }
        Relationships: []
      }
      user_bans: {
        Row: {
          created_at: string
          created_by: string | null
          reason: string
          until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          reason?: string
          until?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          reason?: string
          until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_ips: {
        Row: {
          ip: string
          last_seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ip: string
          last_seen_at?: string
          user_id: string
        }
        Update: {
          ip?: string
          last_seen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_mutes: {
        Row: {
          reason: string
          strikes: number
          until: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          reason?: string
          strikes?: number
          until: string
          updated_at?: string
          user_id: string
        }
        Update: {
          reason?: string
          strikes?: number
          until?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_friend_request: {
        Args: { _request_id: string }
        Returns: {
          adult_verified_at: string | null
          avatar_key: string | null
          avatar_url: string | null
          birth_date: string | null
          created_at: string
          display_name: string
          friend_code: string
          id: string
          last_seen_at: string | null
          status_message: string
          updated_at: string
          username: string | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      add_friend_by_code: {
        Args: { _code: string }
        Returns: {
          adult_verified_at: string | null
          avatar_key: string | null
          avatar_url: string | null
          birth_date: string | null
          created_at: string
          display_name: string
          friend_code: string
          id: string
          last_seen_at: string | null
          status_message: string
          updated_at: string
          username: string | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      apply_strike: {
        Args: { _reason: string; _uid: string }
        Returns: undefined
      }
      approve_join_request: {
        Args: { _approve: boolean; _request_id: string }
        Returns: undefined
      }
      ban_user_and_ip: {
        Args: { _days?: number; _reason?: string; _target_user_id: string }
        Returns: string
      }
      cancel_friend_request: { Args: { _request_id: string }; Returns: boolean }
      cleanup_old_data: { Args: Record<PropertyKey, never>; Returns: undefined }
      confirm_adult: { Args: { _birth_date: string }; Returns: boolean }
      create_group_poll: {
        Args: {
          _anonymous: boolean
          _group_id: string
          _options: string[]
          _question: string
        }
        Returns: {
          content: string
          created_at: string
          group_id: string
          id: string
          image_url: string | null
          media_type: string
          poll_anonymous: boolean
          poll_options: Json | null
          reply_to_id: string | null
          sender_id: string
        }
        SetofOptions: {
          from: "*"
          to: "group_messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      find_user_id_by_email: { Args: { _email: string }; Returns: string }
      generate_friend_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_client_ip: { Args: Record<PropertyKey, never>; Returns: string }
      get_group_poll_results: {
        Args: { _message_ids: string[] }
        Returns: {
          message_id: string
          my_option: number
          option_index: number
          vote_count: number
          voter_names: string[]
        }[]
      }
      get_invite_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string
          display_name: string
          friend_code: string
          invite_count: number
          user_id: string
        }[]
      }
      get_staff_ids: {
        Args: Record<PropertyKey, never>
        Returns: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_adult_user: { Args: { _user_id: string }; Returns: boolean }
      is_banned: { Args: { _user_id: string }; Returns: boolean }
      is_blocked_pair: { Args: { _a: string; _b: string }; Returns: boolean }
      is_group_manager: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      is_group_member: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      is_group_owner: {
        Args: { _group_id: string; _user_id: string }
        Returns: boolean
      }
      is_ip_banned: { Args: { _ip: string }; Returns: boolean }
      join_open_group:
        | { Args: { _group_id: string }; Returns: undefined }
        | {
            Args: { _group_id: string; _passphrase: string }
            Returns: undefined
          }
      open_group_member_count: { Args: { _group_id: string }; Returns: number }
      open_group_member_counts: {
        Args: { _group_ids: string[] }
        Returns: {
          group_id: string
          member_count: number
        }[]
      }
      record_invitation: { Args: { _invite_code: string }; Returns: boolean }
      reject_friend_request: { Args: { _request_id: string }; Returns: boolean }
      remove_group_member: {
        Args: { _group_id: string; _target_user_id: string }
        Returns: undefined
      }
      send_friend_request_by_code: {
        Args: { _code: string }
        Returns: {
          adult_verified_at: string | null
          avatar_key: string | null
          avatar_url: string | null
          birth_date: string | null
          created_at: string
          display_name: string
          friend_code: string
          id: string
          last_seen_at: string | null
          status_message: string
          updated_at: string
          username: string | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      send_friend_request_by_id: {
        Args: { _target_id: string }
        Returns: {
          adult_verified_at: string | null
          avatar_key: string | null
          avatar_url: string | null
          birth_date: string | null
          created_at: string
          display_name: string
          friend_code: string
          id: string
          last_seen_at: string | null
          status_message: string
          updated_at: string
          username: string | null
        }
        SetofOptions: {
          from: "*"
          to: "profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_group_announcement: {
        Args: { _group_id: string; _message_id: string }
        Returns: string
      }
      set_group_join_passphrase: {
        Args: { _group_id: string; _passphrase: string }
        Returns: boolean
      }
      set_group_slow_mode: {
        Args: { _group_id: string; _seconds: number }
        Returns: number
      }
      set_group_subleader: {
        Args: {
          _group_id: string
          _make_subleader: boolean
          _target_user_id: string
        }
        Returns: string
      }
      touch_last_seen: { Args: Record<PropertyKey, never>; Returns: undefined }
      unmute_user: { Args: { _uid: string }; Returns: undefined }
      vote_group_poll: {
        Args: { _message_id: string; _option_index: number }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
