export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      messages: {
        Row: {
          id: string
          phone: string
          message: string
          status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          direction: 'outbound' | 'inbound'
          wablas_id: string | null
          created_at: string
          updated_at: string
          metadata: Json | null
        }
        Insert: {
          id?: string
          phone: string
          message: string
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          direction?: 'outbound' | 'inbound'
          wablas_id?: string | null
          created_at?: string
          updated_at?: string
          metadata?: Json | null
        }
        Update: {
          id?: string
          phone?: string
          message?: string
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          direction?: 'outbound' | 'inbound'
          wablas_id?: string | null
          updated_at?: string
          metadata?: Json | null
        }
        Relationships: []
      }
      contacts: {
        Row: {
          id: string
          phone: string
          name: string | null
          tags: string[] | null
          is_active: boolean
          created_at: string
          updated_at: string
          metadata: Json | null
        }
        Insert: {
          id?: string
          phone: string
          name?: string | null
          tags?: string[] | null
          is_active?: boolean
          created_at?: string
          updated_at?: string
          metadata?: Json | null
        }
        Update: {
          phone?: string
          name?: string | null
          tags?: string[] | null
          is_active?: boolean
          updated_at?: string
          metadata?: Json | null
        }
        Relationships: []
      }
      wablas_messages: {
        Row: {
          id: string
          user_id: string
          contact_id: string | null
          phone: string
          direction: 'inbound' | 'outbound'
          message_text: string
          message_type: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location' | 'list'
          media_url: string | null
          media_id: string | null
          caption: string | null
          status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          wablas_message_id: string | null
          ref_id: string | null
          error_message: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          contact_id?: string | null
          phone: string
          direction?: 'inbound' | 'outbound'
          message_text: string
          message_type?: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location' | 'list'
          media_url?: string | null
          media_id?: string | null
          caption?: string | null
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          wablas_message_id?: string | null
          ref_id?: string | null
          error_message?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          direction?: 'inbound' | 'outbound'
          message_text?: string
          message_type?: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location' | 'list'
          media_url?: string | null
          media_id?: string | null
          caption?: string | null
          status?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed'
          wablas_message_id?: string | null
          ref_id?: string | null
          error_message?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      wablas_schedules: {
        Row: {
          id: string
          user_id: string
          contact_id: string | null
          phone: string
          message_text: string
          message_type: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location'
          media_url: string | null
          caption: string | null
          scheduled_at: string
          timezone: string
          status: 'new' | 'sent' | 'canceled' | 'failed'
          wablas_schedule_id: string | null
          recurring_pattern: Json | null
          error_message: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          contact_id?: string | null
          phone: string
          message_text: string
          message_type?: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location'
          media_url?: string | null
          caption?: string | null
          scheduled_at: string
          timezone?: string
          status?: 'new' | 'sent' | 'canceled' | 'failed'
          wablas_schedule_id?: string | null
          recurring_pattern?: Json | null
          error_message?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          message_text?: string
          message_type?: 'text' | 'image' | 'document' | 'video' | 'audio' | 'location'
          media_url?: string | null
          caption?: string | null
          scheduled_at?: string
          timezone?: string
          status?: 'new' | 'sent' | 'canceled' | 'failed'
          wablas_schedule_id?: string | null
          recurring_pattern?: Json | null
          error_message?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      wablas_config: {
        Row: {
          id: string
          user_id: string
          wablas_token: string
          wablas_secret_key: string
          webhook_url: string
          webhook_secret: string
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          wablas_token: string
          wablas_secret_key: string
          webhook_url: string
          webhook_secret?: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          wablas_token?: string
          wablas_secret_key?: string
          webhook_url?: string
          webhook_secret?: string
          is_active?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      wablas_contacts: {
        Row: {
          id: string
          user_id: string
          contact_id: string | null
          phone: string
          name: string | null
          status: 'new' | 'active' | 'inactive' | 'blacklisted'
          last_message_at: string | null
          last_message_direction: 'inbound' | 'outbound' | null
          metadata: Json
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          contact_id?: string | null
          phone: string
          name?: string | null
          status?: 'new' | 'active' | 'inactive' | 'blacklisted'
          last_message_at?: string | null
          last_message_direction?: 'inbound' | 'outbound' | null
          metadata?: Json
          created_at?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          name?: string | null
          status?: 'new' | 'active' | 'inactive' | 'blacklisted'
          last_message_at?: string | null
          last_message_direction?: 'inbound' | 'outbound' | null
          metadata?: Json
          updated_at?: string
        }
        Relationships: []
      }
      wablas_message_status: {
        Row: {
          id: string
          message_id: string
          status: 'sent' | 'delivered' | 'read' | 'failed'
          status_timestamp: string
          error_message: string | null
          created_at: string
        }
        Insert: {
          id?: string
          message_id: string
          status: 'sent' | 'delivered' | 'read' | 'failed'
          status_timestamp?: string
          error_message?: string | null
          created_at?: string
        }
        Update: never
        Relationships: []
      }
      wablas_webhooks: {
        Row: {
          id: string
          user_id: string
          event_type: 'message.incoming' | 'message.status' | 'device.status'
          payload: Json
          status: 'received' | 'processed' | 'failed'
          error_message: string | null
          created_at: string
          processed_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          event_type: 'message.incoming' | 'message.status' | 'device.status'
          payload: Json
          status?: 'received' | 'processed' | 'failed'
          error_message?: string | null
          created_at?: string
          processed_at?: string | null
        }
        Update: {
          status?: 'received' | 'processed' | 'failed'
          error_message?: string | null
          processed_at?: string | null
        }
        Relationships: []
      }
      broadcast_campaigns: {
        Row: {
          id: string
          name: string
          message: string
          status: 'draft' | 'scheduled' | 'running' | 'completed' | 'failed'
          scheduled_at: string | null
          started_at: string | null
          completed_at: string | null
          total_recipients: number
          sent_count: number
          failed_count: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          message: string
          status?: 'draft' | 'scheduled' | 'running' | 'completed' | 'failed'
          scheduled_at?: string | null
          started_at?: string | null
          completed_at?: string | null
          total_recipients?: number
          sent_count?: number
          failed_count?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          message?: string
          status?: 'draft' | 'scheduled' | 'running' | 'completed' | 'failed'
          scheduled_at?: string | null
          started_at?: string | null
          completed_at?: string | null
          total_recipients?: number
          sent_count?: number
          failed_count?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
